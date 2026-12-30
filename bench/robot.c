#define _GNU_SOURCE
#include <X11/X.h>
#include <X11/XWDFile.h>
#include <X11/Xlib.h>
#include <X11/extensions/XInput2.h>
#include <X11/extensions/XTest.h>
#include <X11/keysym.h>
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define NS_PER_MS 1000000LL
#define NS_PER_S 1000000000LL
#define GAP_LIMIT_NS 200000LL
#define GAP_RECORD_FLOOR_NS 2000LL
#define GAP_CAPACITY 131072
#define NEAR_WINDOW_NS (20 * NS_PER_MS)
#define COLOUR_CAPACITY 16
#define OBSERVER_TIMEOUT_NS (30 * NS_PER_MS)

typedef struct {
  const volatile uint8_t *pixels;
  uint32_t width;
  uint32_t height;
  uint32_t stride;
  uint32_t pixel_offset;
  uint32_t red_mask;
  uint32_t green_mask;
  uint32_t blue_mask;
} Framebuffer;

typedef struct {
  char id[64];
  char input[16];
  char start[16];
  int press_x;
  int press_y;
  int sample_x;
  int sample_y;
  uint32_t wait_colour;
  uint32_t go_colour;
  double tolerance;
  double timeout_ms;
  double delay_ms;
  double jitter_ms;
  double hold_ms;
  int observe;
} Trial;

typedef struct {
  int64_t end;
  int64_t length;
} Gap;

typedef struct {
  uint32_t colour;
  int64_t first_seen;
} ColourSeen;

typedef struct {
  int64_t before;
  int64_t after;
} Sent;

typedef struct {
  int64_t received;
  unsigned long server_ms;
} Delivery;

static Framebuffer framebuffer;
static Display *sender;
static Display *observer;
static int xi_opcode;
static KeyCode space_keycode;
static uint64_t generator_state;
static uint64_t generator_seed;
static Gap gaps[GAP_CAPACITY];
static int gap_count;
static ColourSeen colours[COLOUR_CAPACITY];
static int colour_count;

static inline int64_t now_ns(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return t.tv_sec * NS_PER_S + t.tv_nsec;
}

static void fail(const char *what) {
  fprintf(stderr, "robot: %s: %s\n", what, errno ? strerror(errno) : "failed");
  exit(1);
}

static double next_uniform(void) {
  generator_state += 0x9e3779b97f4a7c15ULL;
  uint64_t z = generator_state;
  z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
  z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
  z ^= z >> 31;
  return (double)(z >> 11) / 9007199254740992.0;
}

static void sleep_until(int64_t deadline) {
  struct timespec t = {deadline / NS_PER_S, deadline % NS_PER_S};
  while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &t, NULL) == EINTR) {
  }
}

static void open_framebuffer(const char *path) {
  int fd = open(path, O_RDONLY);
  if (fd < 0) fail(path);
  struct stat info;
  if (fstat(fd, &info)) fail("fstat");
  const uint8_t *base = mmap(NULL, info.st_size, PROT_READ, MAP_SHARED, fd, 0);
  if (base == MAP_FAILED) fail("mmap");
  close(fd);
  const XWDFileHeader *header = (const XWDFileHeader *)base;
  errno = 0;
  if (ntohl(header->file_version) != XWD_FILE_VERSION) fail("xwd version");
  if (ntohl(header->pixmap_format) != ZPixmap) fail("xwd pixmap format");
  if (ntohl(header->bits_per_pixel) != 32) fail("xwd bits per pixel");
  if (ntohl(header->byte_order) != LSBFirst) fail("xwd byte order");
  framebuffer.pixel_offset =
      ntohl(header->header_size) + ntohl(header->ncolors) * sz_XWDColor;
  framebuffer.pixels = base + framebuffer.pixel_offset;
  framebuffer.width = ntohl(header->pixmap_width);
  framebuffer.height = ntohl(header->pixmap_height);
  framebuffer.stride = ntohl(header->bytes_per_line);
  framebuffer.red_mask = ntohl(header->red_mask);
  framebuffer.green_mask = ntohl(header->green_mask);
  framebuffer.blue_mask = ntohl(header->blue_mask);
}

static const volatile uint32_t *pixel_at(int x, int y) {
  if (x < 0 || y < 0 || x >= (int)framebuffer.width ||
      y >= (int)framebuffer.height)
    return NULL;
  return (const volatile uint32_t *)(framebuffer.pixels +
                                     (size_t)y * framebuffer.stride +
                                     (size_t)x * 4);
}

static uint32_t channel(uint32_t raw, uint32_t mask) {
  return mask ? (raw & mask) >> __builtin_ctz(mask) : 0;
}

static uint32_t to_rgb(uint32_t raw) {
  return channel(raw, framebuffer.red_mask) << 16 |
         channel(raw, framebuffer.green_mask) << 8 |
         channel(raw, framebuffer.blue_mask);
}

static int matches(uint32_t rgb, uint32_t wanted, double tolerance) {
  for (int shift = 0; shift <= 16; shift += 8) {
    int difference = (int)(rgb >> shift & 255) - (int)(wanted >> shift & 255);
    if (abs(difference) > tolerance) return 0;
  }
  return 1;
}

static void remember_colour(uint32_t rgb, int64_t at) {
  for (int i = 0; i < colour_count; i++)
    if (colours[i].colour == rgb) return;
  if (colour_count < COLOUR_CAPACITY)
    colours[colour_count++] = (ColourSeen){rgb, at};
}

static inline void remember_gap(int64_t from, int64_t to) {
  if (to - from >= GAP_RECORD_FLOOR_NS && gap_count < GAP_CAPACITY)
    gaps[gap_count++] = (Gap){to, to - from};
}

static int64_t longest_gap_since(int64_t start) {
  int64_t longest = GAP_RECORD_FLOOR_NS;
  for (int i = 0; i < gap_count; i++)
    if (gaps[i].end > start && gaps[i].length > longest)
      longest = gaps[i].length;
  return longest;
}

static void observe_raw_presses(int enabled) {
  unsigned char bits[XIMaskLen(XI_LASTEVENT)] = {0};
  if (enabled) {
    XISetMask(bits, XI_RawButtonPress);
    XISetMask(bits, XI_RawKeyPress);
  }
  XIEventMask mask = {XIAllMasterDevices, sizeof(bits), bits};
  XISelectEvents(observer, DefaultRootWindow(observer), &mask, 1);
  XSync(observer, True);
}

static void move_pointer(int x, int y) {
  XTestFakeMotionEvent(sender, DefaultScreen(sender), x, y, CurrentTime);
  XSync(sender, False);
}

static void fake_input(int is_space, int pressed) {
  if (is_space)
    XTestFakeKeyEvent(sender, space_keycode, pressed, CurrentTime);
  else
    XTestFakeButtonEvent(sender, Button1, pressed, CurrentTime);
}

static inline Sent send_press(int is_space) {
  Sent sent;
  sent.before = now_ns();
  fake_input(is_space, True);
  XFlush(sender);
  sent.after = now_ns();
  return sent;
}

static void release_at(int is_space, int64_t deadline) {
  sleep_until(deadline);
  fake_input(is_space, False);
  XFlush(sender);
}

static Delivery wait_for_delivery(int is_space, int64_t deadline) {
  Delivery delivery = {0, 0};
  int wanted = is_space ? XI_RawKeyPress : XI_RawButtonPress;
  while (now_ns() < deadline) {
    if (!XPending(observer)) continue;
    int64_t received = now_ns();
    XEvent event;
    XNextEvent(observer, &event);
    if (event.type != GenericEvent || event.xcookie.extension != xi_opcode)
      continue;
    if (!XGetEventData(observer, &event.xcookie)) continue;
    if (event.xcookie.evtype == wanted) {
      delivery.received = received;
      delivery.server_ms = ((XIRawEvent *)event.xcookie.data)->time;
    }
    XFreeEventData(observer, &event.xcookie);
    if (delivery.received) break;
  }
  return delivery;
}

static void print_text(const char *key, const char *value) {
  printf(",\"%s\":\"%s\"", key, value);
}

static void print_time(const char *key, int64_t value) {
  if (value)
    printf(",\"%s\":%lld", key, (long long)value);
  else
    printf(",\"%s\":null", key);
}

static void end_line(void) {
  puts("}");
  fflush(stdout);
}

static void print_error(const char *id, const char *message) {
  printf("{\"id\":\"%s\",\"status\":\"error\"", id);
  print_text("message", message);
  end_line();
}

static void run_trial(const Trial *trial) {
  int is_space = !strcmp(trial->input, "space");
  int start_is_space = !strcmp(trial->start, "space");
  int has_start = strcmp(trial->start, "none") != 0;
  const volatile uint32_t *pixel = pixel_at(trial->sample_x, trial->sample_y);
  if (!pixel || !pixel_at(trial->press_x, trial->press_y)) {
    print_error(trial->id, "sample or press position outside the screen");
    return;
  }
  gap_count = 0;
  colour_count = 0;
  int64_t delay =
      (int64_t)((trial->delay_ms + trial->jitter_ms * next_uniform()) * 1e6);
  int64_t hold = (int64_t)(trial->hold_ms * 1e6);
  int64_t timeout = (int64_t)(trial->timeout_ms * 1e6);
  observe_raw_presses(0);
  move_pointer(trial->press_x, trial->press_y);
  Sent start = {0, 0};
  if (has_start) {
    start = send_press(start_is_space);
    release_at(start_is_space, start.after + hold);
  }
  observe_raw_presses(trial->observe);

  const char *status = NULL;
  int64_t begin = now_ns();
  int64_t deadline = begin + timeout;
  int64_t wait_seen = 0;
  uint32_t last = 0;
  int first = 1;
  while (!wait_seen) {
    uint32_t raw = *pixel;
    int64_t at = now_ns();
    if (first || raw != last) {
      uint32_t rgb = to_rgb(raw);
      remember_colour(rgb, at);
      if (matches(rgb, trial->wait_colour, trial->tolerance)) wait_seen = at;
      last = raw;
      first = 0;
    }
    if (!wait_seen && at > deadline) {
      status = "no_wait_colour";
      break;
    }
  }

  int64_t green = 0;
  int64_t transition_gap = 0;
  int64_t longest = 0;
  uint64_t reads = 0;
  int64_t previous = wait_seen;
  int64_t before_last_load = begin;
  deadline = wait_seen + timeout;
  while (!status && !green) {
    uint32_t raw = *pixel;
    int64_t at = now_ns();
    int64_t gap = at - previous;
    if (gap > longest) longest = gap;
    remember_gap(previous, at);
    int64_t since_last_load = at - before_last_load;
    before_last_load = previous;
    previous = at;
    reads++;
    if (raw != last) {
      uint32_t rgb = to_rgb(raw);
      remember_colour(rgb, at);
      last = raw;
      if (matches(rgb, trial->go_colour, trial->tolerance)) {
        green = at;
        transition_gap = since_last_load;
      } else if (!matches(rgb, trial->wait_colour, trial->tolerance)) {
        status = "unexpected_colour";
      }
    }
    if (!green && !status && at > deadline) status = "no_go_colour";
  }

  int64_t target = green + delay;
  Sent sent = {0, 0};
  Delivery delivery = {0, 0};
  if (green) {
    status = "ok";
    int64_t at = previous;
    while (at < target) {
      at = now_ns();
      int64_t gap = at - previous;
      if (gap > longest) longest = gap;
      remember_gap(previous, at);
      previous = at;
      reads++;
    }
    sent = send_press(is_space);
    int64_t gap = sent.before - previous;
    if (gap > longest) longest = gap;
    remember_gap(previous, sent.before);
    if (trial->observe)
      delivery = wait_for_delivery(is_space, sent.after + OBSERVER_TIMEOUT_NS);
    release_at(is_space, sent.after + hold);
  }

  printf("{\"id\":\"%s\"", trial->id);
  print_text("status", status);
  print_text("input", trial->input);
  print_text("start", trial->start);
  printf(",\"seed\":%llu,\"delayNs\":%lld", (unsigned long long)generator_seed,
         (long long)delay);
  printf(",\"press\":[%d,%d],\"sample\":[%d,%d]", trial->press_x,
         trial->press_y, trial->sample_x, trial->sample_y);
  print_time("startBeforeNs", start.before);
  print_time("startAfterNs", start.after);
  print_time("waitSeenNs", wait_seen);
  print_time("greenNs", green);
  print_time("sendBeforeNs", sent.before);
  print_time("sendAfterNs", sent.after);
  if (green) {
    int64_t near = longest_gap_since(green - NEAR_WINDOW_NS);
    printf(",\"longestGapNs\":%lld,\"nearGapNs\":%lld,\"transitionGapNs\":%lld",
           (long long)longest, (long long)near, (long long)transition_gap);
    printf(",\"overshootNs\":%lld", (long long)(sent.before - target));
    printf(",\"dropStrict\":%s,\"dropNear\":%s",
           longest > GAP_LIMIT_NS ? "true" : "false",
           near > GAP_LIMIT_NS ? "true" : "false");
  }
  printf(",\"observed\":%s", trial->observe ? "true" : "false");
  if (trial->observe && green)
    print_text("delivery", delivery.received ? "seen" : "timeout");
  print_time("deliveredNs", delivery.received);
  if (delivery.received) printf(",\"serverMs\":%lu", delivery.server_ms);
  printf(",\"reads\":%llu,\"gapsOverLimit\":[", (unsigned long long)reads);
  int printed = 0;
  for (int i = 0; i < gap_count; i++)
    if (gaps[i].length > GAP_LIMIT_NS)
      printf("%s[%lld,%lld]", printed++ ? "," : "",
             (long long)(gaps[i].end - (green ? green : begin)),
             (long long)gaps[i].length);
  printf("],\"gapListFull\":%s,\"colours\":[",
         gap_count == GAP_CAPACITY ? "true" : "false");
  for (int i = 0; i < colour_count; i++)
    printf("%s[\"%06x\",%lld]", i ? "," : "", colours[i].colour,
           (long long)colours[i].first_seen);
  printf("]");
  end_line();
}

static int read_number(const char *text, double *number) {
  char *end;
  *number = strtod(text, &end);
  return end != text && !*end && isfinite(*number) && *number >= 0;
}

static int read_position(const char *text, int *x, int *y) {
  int length = 0;
  return sscanf(text, "%d,%d%n", x, y, &length) == 2 && !text[length];
}

static int read_colour(const char *text, uint32_t *colour) {
  if (strlen(text) != 6 || strspn(text, "0123456789abcdefABCDEF") != 6)
    return 0;
  *colour = strtoul(text, NULL, 16);
  return 1;
}

static int read_trial(char *arguments, Trial *trial) {
  *trial = (Trial){.id = "0",
                   .input = "click",
                   .start = "none",
                   .tolerance = 8,
                   .timeout_ms = 8000,
                   .delay_ms = 200,
                   .jitter_ms = 16.7,
                   .hold_ms = 40};
  int has_press = 0, has_sample = 0, has_wait = 0, has_go = 0;
  char *position;
  for (char *word = strtok_r(arguments, " \n", &position); word;
       word = strtok_r(NULL, " \n", &position)) {
    char *value = strchr(word, '=');
    if (!value) return 0;
    *value++ = 0;
    int valid = 1;
    if (!strcmp(word, "id"))
      snprintf(trial->id, sizeof(trial->id), "%s", value);
    else if (!strcmp(word, "input"))
      snprintf(trial->input, sizeof(trial->input), "%s", value);
    else if (!strcmp(word, "start"))
      snprintf(trial->start, sizeof(trial->start), "%s", value);
    else if (!strcmp(word, "press"))
      valid = has_press =
          read_position(value, &trial->press_x, &trial->press_y);
    else if (!strcmp(word, "sample"))
      valid = has_sample =
          read_position(value, &trial->sample_x, &trial->sample_y);
    else if (!strcmp(word, "wait"))
      valid = has_wait = read_colour(value, &trial->wait_colour);
    else if (!strcmp(word, "go"))
      valid = has_go = read_colour(value, &trial->go_colour);
    else if (!strcmp(word, "tolerance"))
      valid = read_number(value, &trial->tolerance);
    else if (!strcmp(word, "timeoutMs"))
      valid = read_number(value, &trial->timeout_ms);
    else if (!strcmp(word, "delayMs"))
      valid = read_number(value, &trial->delay_ms);
    else if (!strcmp(word, "jitterMs"))
      valid = read_number(value, &trial->jitter_ms);
    else if (!strcmp(word, "holdMs"))
      valid = read_number(value, &trial->hold_ms);
    else if (!strcmp(word, "observe")) {
      valid = !strcmp(value, "0") || !strcmp(value, "1");
      trial->observe = *value == '1';
    } else
      valid = 0;
    if (!valid) return 0;
  }
  int input_known =
      !strcmp(trial->input, "click") || !strcmp(trial->input, "space");
  int start_known = !strcmp(trial->start, "none") ||
                    !strcmp(trial->start, "click") ||
                    !strcmp(trial->start, "space");
  return input_known && start_known && has_press && has_sample && has_wait &&
         has_go;
}

static Window largest_window(void) {
  Window root = DefaultRootWindow(sender), parent, *children, largest = None;
  unsigned count;
  long largest_area = 0;
  if (!XQueryTree(sender, root, &root, &parent, &children, &count)) return None;
  for (unsigned i = 0; i < count; i++) {
    XWindowAttributes attributes;
    if (!XGetWindowAttributes(sender, children[i], &attributes)) continue;
    long area = (long)attributes.width * attributes.height;
    if (attributes.map_state == IsViewable && area > largest_area) {
      largest_area = area;
      largest = children[i];
    }
  }
  if (children) XFree(children);
  return largest;
}

static void focus_largest_window(void) {
  Window window = largest_window();
  if (window == None) {
    print_error("focus", "no window to focus");
    return;
  }
  XWindowAttributes attributes;
  XGetWindowAttributes(sender, window, &attributes);
  XSetInputFocus(sender, window, RevertToPointerRoot, CurrentTime);
  XSync(sender, False);
  Window focused;
  int revert;
  XGetInputFocus(sender, &focused, &revert);
  printf("{\"id\":\"focus\",\"status\":\"%s\"",
         focused == window ? "ok" : "not_focused");
  printf(",\"window\":%lu,\"x\":%d,\"y\":%d,\"width\":%d,\"height\":%d", window,
         attributes.x, attributes.y, attributes.width, attributes.height);
  end_line();
}

static void print_pixel(const char *arguments) {
  int x, y;
  const volatile uint32_t *pixel =
      sscanf(arguments, "%d,%d", &x, &y) == 2 ? pixel_at(x, y) : NULL;
  if (!pixel) {
    print_error("pixel", "bad position");
    return;
  }
  printf("{\"id\":\"pixel\",\"status\":\"ok\",\"colour\":\"%06x\"",
         to_rgb(*pixel));
  end_line();
}

static void pin_to_cpu(int cpu, int priority) {
  cpu_set_t cpus;
  CPU_ZERO(&cpus);
  CPU_SET(cpu, &cpus);
  if (sched_setaffinity(0, sizeof(cpus), &cpus)) fail("sched_setaffinity");
  if (mlockall(MCL_CURRENT | MCL_FUTURE)) fail("mlockall");
  if (priority > 0) {
    struct sched_param parameters = {.sched_priority = priority};
    if (sched_setscheduler(0, SCHED_FIFO, &parameters)) fail("SCHED_FIFO");
  }
}

static void connect_to_display(const char *name) {
  int event, error, major = 2, minor = 2;
  sender = XOpenDisplay(name);
  observer = XOpenDisplay(name);
  errno = 0;
  if (!sender || !observer) fail("XOpenDisplay");
  if (!XTestQueryExtension(sender, &event, &error, &major, &minor))
    fail("XTEST");
  if (!XQueryExtension(observer, "XInputExtension", &xi_opcode, &event, &error))
    fail("XInput");
  major = 2;
  minor = 2;
  if (XIQueryVersion(observer, &major, &minor) != Success) fail("XInput2");
  space_keycode = XKeysymToKeycode(sender, XK_space);
  if (!space_keycode) fail("space keycode");
}

int main(int argc, char **argv) {
  if (argc != 6) {
    fprintf(stderr, "usage: robot display framebuffer cpu priority seed\n");
    return 2;
  }
  int cpu = atoi(argv[3]);
  int priority = atoi(argv[4]);
  generator_seed = strtoull(argv[5], NULL, 10);
  generator_state = generator_seed;
  open_framebuffer(argv[2]);
  connect_to_display(argv[1]);
  pin_to_cpu(cpu, priority);
  printf("{\"id\":\"ready\",\"status\":\"ok\",\"width\":%u,\"height\":%u",
         framebuffer.width, framebuffer.height);
  printf(",\"stride\":%u,\"pixelOffset\":%u", framebuffer.stride,
         framebuffer.pixel_offset);
  printf(",\"redMask\":\"%06x\",\"greenMask\":\"%06x\",\"blueMask\":\"%06x\"",
         framebuffer.red_mask, framebuffer.green_mask, framebuffer.blue_mask);
  printf(",\"cpu\":%d,\"priority\":%d,\"seed\":%llu", cpu, priority,
         (unsigned long long)generator_seed);
  end_line();

  char line[1024];
  while (fgets(line, sizeof(line), stdin)) {
    Trial trial;
    if (!strncmp(line, "trial ", 6)) {
      if (read_trial(line + 6, &trial))
        run_trial(&trial);
      else
        print_error("trial", "bad trial command");
    } else if (!strncmp(line, "focus", 5)) {
      focus_largest_window();
    } else if (!strncmp(line, "pixel ", 6)) {
      print_pixel(line + 6);
    } else {
      print_error("command", "unknown command");
    }
  }
  XCloseDisplay(observer);
  XCloseDisplay(sender);
  return 0;
}
