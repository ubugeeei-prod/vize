import { readPreviewExclusionFeedback } from "../components/previewExclusionFeedback";

interface Cell<T> {
  value: T;
}
interface PreviewFrameOptions<Frame> {
  iframe: Readonly<Cell<Frame | null | undefined>>;
  ready: Cell<boolean>;
  excluded: Cell<string[]>;
  values: Readonly<Cell<Record<string, unknown>>>;
  attrs: Readonly<Cell<Record<string, unknown>>>;
  slots: Readonly<Cell<Record<string, string>>>;
  origin: () => string;
  send: (frame: Frame, type: string, payload?: unknown) => void;
  snapshot: (values: Record<string, unknown>) => Record<string, unknown>;
}

/** Own preview requests and feedback while the panel retains its Vue lifecycle. */
export function createPreviewFrameController<Frame extends { readonly contentWindow: unknown }>(
  options: PreviewFrameOptions<Frame>,
) {
  const {
    iframe: iframeRef,
    ready: iframeReady,
    excluded: previewExcludedFields,
    values: appliedValues,
    attrs: variantAttrs,
    slots: slotContent,
    origin,
    send: sendMessage,
    snapshot: snapshotMessageRecord,
  } = options;
  let previewPropsRequestId = 0;
  let previewInputNames = new Set<string>();
  let previewPropNames = new Set<string>();
  function sendPreviewProps(iframe: Frame, values: Record<string, unknown>): void {
    const propsSnapshot = snapshotMessageRecord(values);
    const attrsSnapshot = snapshotMessageRecord(variantAttrs.value);
    previewPropsRequestId += 1;
    previewPropNames = new Set(Object.keys(propsSnapshot));
    previewInputNames = new Set([...previewPropNames, ...Object.keys(attrsSnapshot)]);
    previewExcludedFields.value = [];
    sendMessage(iframe, "musea:set-props", {
      props: propsSnapshot,
      attrs: attrsSnapshot,
      requestId: previewPropsRequestId,
    });
  }

  function clearPreviewFeedback() {
    previewPropsRequestId += 1;
    previewInputNames = new Set();
    previewPropNames = new Set();
    previewExcludedFields.value = [];
  }

  function onReadyMessage(event: MessageEvent) {
    if (event.origin !== origin()) return;
    const data = event.data;
    if (data?.type !== "musea:ready" && data?.type !== "musea:props-excluded") return;
    if (event.source !== iframeRef.value?.contentWindow) return;
    if (data.type === "musea:props-excluded") {
      const excluded = readPreviewExclusionFeedback(
        event,
        origin(),
        iframeRef.value?.contentWindow,
        previewPropsRequestId,
        previewInputNames,
      );
      if (excluded !== undefined) {
        previewExcludedFields.value = excluded.filter((name) => previewPropNames.has(name));
      }
      return;
    }
    iframeReady.value = true;
    // Send initial props if any
    const iframe = iframeRef.value;
    if (!iframe) return;
    if (Object.keys(appliedValues.value).length > 0 || Object.keys(variantAttrs.value).length > 0) {
      sendPreviewProps(iframe, appliedValues.value);
    }
    if (Object.keys(slotContent.value).length > 0) {
      sendMessage(iframe, "musea:set-slots", { slots: slotContent.value });
    }
  }

  function requestIframeReady() {
    const iframe = iframeRef.value;
    if (!iframe) return;
    iframeReady.value = false;
    clearPreviewFeedback();
    sendMessage(iframe, "musea:request-ready");
  }
  return { sendPreviewProps, clearPreviewFeedback, onReadyMessage, requestIframeReady };
}
