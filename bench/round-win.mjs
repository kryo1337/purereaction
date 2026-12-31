import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const bench = fileURLToPath(new URL("./", import.meta.url));
const bundle = fileURLToPath(new URL("../", import.meta.url));
const dataDir = `${bench}data/`;
const robotPaths = [
  process.env.ROBOT_WIN_PATH,
  `${bench}robot-win/robot-win.exe`,
  `${bench}robot-win/target/x86_64-pc-windows-gnu/release/robot-win.exe`,
];

const { values: options } = parseArgs({
  options: {
    quick: { type: "boolean", default: false },
    local: { type: "boolean", default: false },
    only: { type: "string" },
  },
});

const now = new Date();
const two = (value) => String(value).padStart(2, "0");
const stamp = `win-${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
const logFile = `${dataDir}${stamp}-log.txt`;
const answerTimeoutMs = 60000;
const runTimeoutMs = 6 * 60000;

mkdirSync(dataDir, { recursive: true });

function log(text) {
  const line = `[${new Date().toISOString()}] ${text}\n`;
  appendFileSync(logFile, line);
  process.stdout.write(line);
}

function save(name, value) {
  writeFileSync(`${dataDir}${stamp}-${name}`, value);
}

const questions = {
  system:
    "Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,OSArchitecture | ConvertTo-Json",
  processor:
    "Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors | ConvertTo-Json",
  memory: "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory",
  graphics:
    "Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate,VideoModeDescription | ConvertTo-Json",
  monitors:
    "Get-CimInstance -Namespace root\\wmi WmiMonitorID | ForEach-Object { -join ($_.UserFriendlyName | Where-Object { $_ } | ForEach-Object { [char]$_ }) }",
  graphicsDrivers:
    "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' | Select-Object HwSchMode,TdrLevel | ConvertTo-Json",
  directX:
    "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences' | ConvertTo-Json",
  gameConfig:
    "Get-ItemProperty 'HKCU:\\System\\GameConfigStore' | Select-Object GameDVR_Enabled,GameDVR_FSEBehaviorMode,GameDVR_DXGIHonorFSEWindowsCompatible | ConvertTo-Json",
  gameMode:
    "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\GameBar' | Select-Object AutoGameModeEnabled,AllowAutoGameMode | ConvertTo-Json",
  powerPlan: "powercfg /getactivescheme",
  bootTimers: "bcdedit /enum '{current}'",
  scaling:
    "Get-ItemProperty 'HKCU:\\Control Panel\\Desktop' | Select-Object LogPixels,Win8DpiScaling | ConvertTo-Json",
};

function askSystem() {
  const answers = {};
  for (const [name, question] of Object.entries(questions)) {
    const { stdout, stderr, status } = spawnSync(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", question],
      { encoding: "utf8", timeout: 30000 },
    );
    answers[name] =
      status === 0
        ? stdout.trim()
        : { failed: (stderr || "").trim().slice(0, 300) };
  }
  save("system.json", JSON.stringify(answers, null, 2));
  log("system information saved");
}

function testFrameLog() {
  const binary = [process.env.PRESENTMON_PATH, `${bundle}PresentMon.exe`].find(
    (path) => path && existsSync(path),
  );
  if (!binary) throw new Error("PresentMon.exe was not found");
  const file = `${dataDir}${stamp}-frames.csv`;
  const { status, stdout, stderr, error } = spawnSync(
    binary,
    [
      "--output_file",
      file,
      "--qpc_time",
      "--no_console_stats",
      "--session_name",
      "purereaction-test",
      "--stop_existing_session",
      "--timed",
      "5",
      "--terminate_after_timed",
    ],
    { timeout: 40000 },
  );
  const said = `${stdout ?? ""}${stderr ?? ""}`.replaceAll("\0", "").trim();
  const size = existsSync(file) ? statSync(file).size : null;
  log(
    `frame log: code ${status}, file of ${size} bytes, said ${JSON.stringify(said.slice(0, 500))}${error ? `, ${error.message}` : ""}`,
  );
}

function talkToRobot() {
  const binary = robotPaths.find((path) => path && existsSync(path));
  if (!binary) throw new Error("robot-win.exe was not found");
  const child = spawn(binary, ["-1", "1", "1"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stderr.on("data", (text) => log(`robot stderr: ${text}`));
  child.on("error", (err) => log(`robot did not start: ${err.message}`));
  child.stdin.on("error", () => {});
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  const nextLine = async () => {
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("the robot did not answer")),
        answerTimeoutMs,
      );
    });
    try {
      const { value, done } = await Promise.race([lines.next(), late]);
      if (done) throw new Error("the robot stopped");
      return value;
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    nextLine,
    ask(command) {
      child.stdin.write(`${command}\n`);
      return nextLine();
    },
    stop() {
      child.stdin.end();
      setTimeout(() => child.kill(), 2000).unref();
    },
  };
}

async function testRobot() {
  const robot = talkToRobot();
  const answers = {};
  try {
    answers.ready = await robot.nextLine();
    log(`robot ready: ${answers.ready}`);
    const { width = 1920, height = 1080 } = JSON.parse(answers.ready);
    const centre = `${Math.round(width / 2)},${Math.round(height / 2)}`;
    const commands = [
      "clock",
      `pixel ${centre}`,
      "latency n=50",
      `probe frames=240 sample=${centre}`,
      "clock",
    ];
    for (const command of commands) {
      answers[command] = await robot.ask(command);
      log(`robot ${command}: ${answers[command].slice(0, 600)}`);
    }
  } finally {
    robot.stop();
    save("robot.json", JSON.stringify(answers, null, 2));
  }
}

function runBench({ name, targets, trials, runs = 1, watch, presents = true }) {
  const out = `${stamp}-${name}`;
  log(`run ${out}: ${targets}, ${runs} x ${trials} clicks, watch ${watch}`);
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        `${bench}run.mjs`,
        "--backend",
        "windows",
        "--targets",
        targets,
        "--inputs",
        "click",
        "--runs",
        String(runs),
        "--trials",
        String(trials),
        "--out",
        out,
      ],
      {
        cwd: bench,
        env: {
          ...process.env,
          BENCH_WIN_WATCH: watch,
          BENCH_WIN_PRESENTS: presents ? "1" : "0",
          BENCH_PAGE_ROOT: process.env.BENCH_PAGE_ROOT ?? `${bundle}page`,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const keep = (text) => appendFileSync(logFile, text);
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      log(`run ${out} took too long and is stopped`);
      spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
        stdio: "ignore",
      });
    }, runTimeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      log(`run ${out} did not start: ${err.message}`);
      resolve(null);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      log(`run ${out} ended with code ${code}`);
      resolve(code);
    });
  });
}

const few = options.quick ? 3 : 10;
const live = options.quick ? 2 : 5;
const localRuns = [
  {
    name: "page-signal",
    targets: "page",
    trials: few,
    runs: 2,
    watch: "signal",
  },
  { name: "page-dup", targets: "page", trials: few, runs: 2, watch: "dup" },
  { name: "page-gdi", targets: "page", trials: few, runs: 2, watch: "gdi" },
  {
    name: "page-quiet",
    targets: "page",
    trials: few,
    runs: 2,
    watch: "signal",
    presents: false,
  },
];
const liveRuns = [
  {
    name: "hb-signal",
    targets: "humanbenchmark",
    trials: live,
    watch: "signal",
  },
  {
    name: "fst-signal",
    targets: "freescreentest",
    trials: live,
    watch: "signal",
  },
  { name: "hb-dup", targets: "humanbenchmark", trials: live, watch: "dup" },
  { name: "fst-dup", targets: "freescreentest", trials: live, watch: "dup" },
];

const stages = [
  ["system", askSystem],
  ["robot", testRobot],
  ["frames", testFrameLog],
  ...[...localRuns, ...(options.local ? [] : liveRuns)].map((run) => [
    run.name,
    () => runBench(run),
  ]),
];

process.on("uncaughtException", (err) => log(`error: ${err.stack ?? err}`));
log(`round ${stamp} starts${options.quick ? " (quick)" : ""}`);
for (const [name, stage] of stages) {
  if (options.only && !options.only.split(",").includes(name)) continue;
  log(`stage ${name}`);
  try {
    await stage();
  } catch (err) {
    log(`stage ${name} failed: ${err.stack ?? err}`);
  }
}
log("round finished");
