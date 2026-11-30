interface PreviewFeedbackEvent {
  origin: string;
  source: unknown;
  data: unknown;
}

/** Read feedback from the active preview and current input snapshot only. */
export function readPreviewExclusionFeedback(
  event: PreviewFeedbackEvent,
  origin: string,
  source: unknown,
  requestId: number,
  inputNames: ReadonlySet<string>,
): string[] | undefined {
  if (!source || event.source !== source || event.origin !== origin) return;
  const data = event.data;
  if (typeof data !== "object" || data === null || !("type" in data)) return;
  if (data.type !== "musea:props-excluded" || !("payload" in data)) return;
  const payload = data.payload;
  if (typeof payload !== "object" || payload === null) return;
  if (!("requestId" in payload) || payload.requestId !== requestId) return;
  if (!("names" in payload) || !Array.isArray(payload.names)) return;
  if (
    payload.names.length > inputNames.size ||
    payload.names.some((name: unknown) => typeof name !== "string" || !inputNames.has(name)) ||
    new Set(payload.names).size !== payload.names.length
  ) {
    return;
  }
  return [...payload.names] as string[];
}
