import assert from "node:assert/strict";
import test from "node:test";
import { createPreviewFrameController } from "../composables/previewFrameController.ts";

const origin = "http://musea.test";

function fixture() {
  const frame = { contentWindow: {} };
  const iframe: { value: typeof frame | null } = { value: frame };
  const ready = { value: false };
  const excluded = { value: [] as string[] };
  const values = {
    value: Object.fromEntries([
      ["label", "edited"],
      ["constructor", "literal"],
      ["hasOwnProperty", "literal"],
      ["scope.name", "retained"],
      ["__proto__", { own: true }],
    ]) as Record<string, unknown>,
  };
  const attrs = {
    value: { "data-state": "fresh", onClick: "retained" } as Record<string, unknown>,
  };
  const slots = { value: { default: "slot content" } as Record<string, string> };
  const sent: Array<{ frame: unknown; type: string; payload: unknown }> = [];
  const controller = createPreviewFrameController({
    iframe,
    ready,
    excluded,
    values,
    attrs,
    slots,
    origin: () => origin,
    snapshot: (record) => structuredClone(record),
    send: (target, type, payload = {}) =>
      sent.push({ frame: target, type, payload: structuredClone(payload) }),
  });
  const message = (
    type: string,
    payload: unknown = {},
    source: unknown = frame.contentWindow,
    eventOrigin = origin,
  ) => ({ origin: eventOrigin, source, data: { type, payload } }) as MessageEvent;
  return { frame, iframe, ready, excluded, values, attrs, slots, sent, controller, message };
}

void test("preview load and ready preserve full props, attrs, slots and frame routing", () => {
  const f = fixture();
  f.controller.requestIframeReady();
  f.controller.onReadyMessage(f.message("musea:ready", {}, {}, origin));
  f.controller.onReadyMessage(
    f.message("musea:ready", {}, f.frame.contentWindow, "https://other.test"),
  );
  f.controller.onReadyMessage(f.message("other"));
  assert.equal(f.ready.value, false);
  assert.deepEqual(
    f.sent.map(({ type, payload }) => ({ type, payload })),
    [{ type: "musea:request-ready", payload: {} }],
  );
  f.controller.onReadyMessage(f.message("musea:ready"));
  assert.equal(f.ready.value, true);
  assert.deepEqual(
    f.sent.map(({ type, payload }) => ({ type, payload })),
    [
      { type: "musea:request-ready", payload: {} },
      {
        type: "musea:set-props",
        payload: { props: f.values.value, attrs: f.attrs.value, requestId: 2 },
      },
      { type: "musea:set-slots", payload: { slots: f.slots.value } },
    ],
  );
  assert.ok(f.sent.every((row) => row.frame === f.frame));
  const payload = f.sent[1]!.payload as {
    props: Record<string, unknown>;
    attrs: Record<string, unknown>;
  };
  assert.notEqual(payload.props, f.values.value);
  assert.notEqual(payload.attrs, f.attrs.value);
  assert.equal(Object.hasOwn(payload.props, "__proto__"), true);
  assert.equal(Object.getPrototypeOf(payload.props), Object.prototype);
});

void test("runtime feedback is request-bound, frame-bound and limited to sent raw fields", () => {
  const f = fixture();
  f.controller.onReadyMessage(f.message("musea:ready"));
  const payload = { requestId: 1, names: ["scope.name", "onClick"] };
  f.controller.onReadyMessage(f.message("musea:props-excluded", payload));
  assert.deepEqual(f.excluded.value, ["scope.name"]);
  for (const event of [
    f.message("musea:props-excluded", { ...payload, requestId: 0 }),
    f.message("musea:props-excluded", { ...payload, names: ["not-sent"] }),
    f.message("musea:props-excluded", payload, {}),
    f.message("musea:props-excluded", payload, f.frame.contentWindow, "https://other.test"),
  ])
    f.controller.onReadyMessage(event);
  assert.deepEqual(f.excluded.value, ["scope.name"]);
  f.controller.clearPreviewFeedback();
  assert.deepEqual(f.excluded.value, []);
  f.controller.onReadyMessage(f.message("musea:props-excluded", payload));
  assert.deepEqual(f.excluded.value, []);
  f.controller.requestIframeReady();
  assert.equal(f.ready.value, false);
  f.controller.onReadyMessage(f.message("musea:ready"));
  const latest = f.sent.findLast((row) => row.type === "musea:set-props")!;
  assert.equal((latest.payload as { requestId: number }).requestId, 4);
  assert.equal(f.ready.value, true);
});

void test("empty values, attrs-only input and missing frames retain ready/send behavior", () => {
  const f = fixture();
  f.values.value = {};
  f.attrs.value = { "data-only": "retained" };
  f.slots.value = {};
  f.controller.onReadyMessage(f.message("musea:ready"));
  assert.deepEqual(
    f.sent.map(({ type, payload }) => ({ type, payload })),
    [
      {
        type: "musea:set-props",
        payload: { props: {}, attrs: { "data-only": "retained" }, requestId: 1 },
      },
    ],
  );
  f.sent.length = 0;
  f.attrs.value = {};
  f.controller.onReadyMessage(f.message("musea:ready"));
  assert.equal(f.ready.value, true);
  assert.deepEqual(f.sent, []);
  f.iframe.value = null;
  f.controller.requestIframeReady();
  assert.equal(f.ready.value, true);
  f.controller.onReadyMessage(f.message("musea:ready"));
  assert.deepEqual(f.sent, []);
});
