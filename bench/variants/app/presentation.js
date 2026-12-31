const STEP = self.crossOriginIsolated ? 0 : 4;

export const PRESENTATION_LIMIT = 5000;
export const stepNote = STEP ? `, ${STEP} ms steps` : "";
export const hasElementTiming =
  self.PerformanceObserver?.supportedEntryTypes?.includes("element") ?? false;

export function readPresentation({ presentationTime, renderTime }) {
  const reported = presentationTime || renderTime;
  return reported ? reported - STEP / 2 : null;
}
