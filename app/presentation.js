const STEP = self.crossOriginIsolated ? 0 : 4;
const SETTLING_FRAMES = 3;

export const PRESENTATION_LIMIT = 5000;
export const UNKNOWN = { onset: null, source: "unknown" };
export const hasElementTiming =
  self.PerformanceObserver?.supportedEntryTypes?.includes("element") ?? false;

export function readPresentation({ presentationTime, renderTime }) {
  const reported = presentationTime || renderTime;
  if (!reported) return null;
  return {
    onset: reported - STEP / 2,
    source: STEP ? `presentation, ${STEP} ms steps` : "presentation",
  };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function estimatePresentation(frameTimes, drawTime) {
  const settled = frameTimes.slice(SETTLING_FRAMES);
  const interval = median(settled.slice(1).map((time, i) => time - settled[i]));
  if (!(interval > 0)) return UNKNOWN;
  const frameTime = frameTimes.at(-1);
  const missed = Math.max(0, Math.floor((drawTime - frameTime) / interval));
  return { onset: frameTime + (1 + missed) * interval, source: "refresh" };
}
