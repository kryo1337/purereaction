export const traceCategories = [
  "viz",
  "benchmark",
  "cc",
  "input",
  "graphics.pipeline",
  "blink.user_timing",
];

export const displayedEventName = "Display::FrameDisplayed";

const unsafeInteger = /([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g;

export function parseTrace(buffer) {
  const text = buffer.toString("utf8");
  const { traceEvents } = JSON.parse(
    text.replace(unsafeInteger, (_, before, digits) => `${before}"${digits}"`),
  );
  return traceEvents
    .filter((event) => event.ph !== "M")
    .sort((a, b) => a.ts - b.ts);
}

export function findMark(events, name) {
  const mark = events.find(
    (event) => event.name === name && event.cat.includes("blink.user_timing"),
  );
  return mark && { ts: mark.ts, startTime: mark.args.data.startTime };
}

function pipelineSteps(events, step) {
  return events.filter(
    (event) => event.args?.chrome_graphics_pipeline?.step === step,
  );
}

export function findDisplayedFrame(events, markTs) {
  const mainFrame = events.find(
    (event) =>
      event.name === "ProxyMain::BeginMainFrame" &&
      event.ph === "X" &&
      event.args.main_frame_pipeline &&
      event.ts <= markTs &&
      event.ts + event.dur >= markTs,
  );
  const { main_frame_id: mainFrameId } =
    mainFrame?.args.main_frame_pipeline ?? {};
  const drawn = events.find(
    ({ name, args }) =>
      name === "MainFrame.Draw" &&
      args.main_frame_pipeline?.main_frame_id === mainFrameId,
  );
  const drawnSequence =
    drawn?.args.main_frame_pipeline.last_begin_frame_id_during_first_draw
      ?.sequence_number;
  const received = pipelineSteps(events, "STEP_RECEIVE_BEGIN_FRAME").find(
    ({ pid, args }) =>
      pid === mainFrame?.pid &&
      args.chrome_graphics_pipeline.frame_sequence === drawnSequence,
  );
  const surfaceId =
    received?.args.chrome_graphics_pipeline.surface_frame_trace_id;
  const aggregated = pipelineSteps(events, "STEP_SURFACE_AGGREGATION").find(
    ({ args }) =>
      args.chrome_graphics_pipeline.aggregated_surface_frame_trace_ids?.includes(
        surfaceId,
      ),
  );
  const displayId = aggregated?.args.chrome_graphics_pipeline.display_trace_id;
  const swapped = pipelineSteps(events, "STEP_FINISH_BUFFER_SWAP").find(
    ({ args }) => args.chrome_graphics_pipeline.display_trace_id === displayId,
  );
  const displayed = events.filter((event) => event.name === displayedEventName);
  const matching =
    surfaceId !== undefined &&
    swapped &&
    displayed.find((event) => event.ts >= swapped.ts);
  const displayedEnd = matching ? matching.ts + (matching.dur ?? 0) : null;
  const firstAfterMark = displayed.find((event) => event.ts >= markTs);
  return {
    drawAndSwapTs: aggregated?.ts ?? null,
    swapFinishedTs: swapped?.ts ?? null,
    displayedTs: displayedEnd,
    displayedPhase: matching?.ph ?? null,
    firstDisplayedAfterMarkTs: firstAfterMark?.ts ?? null,
  };
}
