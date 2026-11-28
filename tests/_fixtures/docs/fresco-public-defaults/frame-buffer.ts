import assert from "node:assert/strict";

import { FrameBuffer, type FrameBufferProps } from "@vizejs/fresco/components";
import {
  findNodes,
  renderTui,
  type FrescoFrameSnapshot,
  type RenderTuiResult,
} from "@vizejs/fresco/testing";
import { getCurrentInstance, h, nextTick } from "vue";

/** Check real host-property presence as well as the native payload that drops false flags. */
export function assertFrameBufferProjection(
  mounted: RenderTuiResult,
  input: FrameBufferProps,
  frame: FrescoFrameSnapshot,
  normalizedStyle?: { width: string; height: string; paddingLeft: number },
): void {
  const hosts = findNodes(mounted.root, (node) => node.type === "raw");
  assert.equal(hosts.length, 1, "FrameBuffer: one actual raw host node");
  const host = hosts[0];
  const payloads = frame.protocolNodes.filter((node) => node.nodeType === "raw");
  assert.equal(payloads.length, 1, "FrameBuffer: one actual raw protocol node");
  const payload = payloads[0];
  assert.ok(host && payload?.nodeType === "raw");
  assert.deepEqual(host.props.lines, input.lines, "FrameBuffer: exact host rows");
  assert.deepEqual(payload.lines, input.lines, "FrameBuffer: exact native rows");
  assert.deepEqual(host.props.style, input.style);
  assert.deepEqual(payload.style, normalizedStyle);
  assert.equal(host.props.border, input.border);
  assert.equal(payload.border, input.border);
  for (const key of ["fg", "bg"] as const) {
    assert.equal(host.props[key], input[key]);
    assert.equal(payload.appearance?.[key], input[key]);
  }
  for (const key of ["bold", "dim", "italic", "underline", "inverse"] as const) {
    const expected = Object.hasOwn(input, key) ? input[key] : false;
    assert.equal(host.props[key], expected, `FrameBuffer.${key}: actual host value`);
    assert.equal(
      Object.hasOwn(host.props, key),
      expected !== undefined,
      `FrameBuffer.${key}: omitted false survives host props; explicit undefined is absent`,
    );
    assert.equal(payload.appearance?.[key], expected === true ? true : undefined);
  }
}

/** Verify explicit colors, border, normalized dimensions, and unmodified padded/empty/Unicode rows. */
export async function observeStyledFrameBuffer(warnings: string[]): Promise<FrescoFrameSnapshot> {
  const input: FrameBufferProps = {
    lines: Object.freeze(["  padded  ", "", "日本語 🐟"]),
    style: { width: 12, height: 3, paddingLeft: 1 },
    fg: "cyan",
    bg: "black",
    border: "double",
  };
  const mounted = renderTui({
    setup() {
      const instance = getCurrentInstance();
      assert.ok(instance);
      instance.appContext.config.warnHandler = (message) =>
        warnings.push(`FrameBuffer: ${message}`);
      return () => h(FrameBuffer, input);
    },
  });
  try {
    await nextTick();
    const frame = mounted.captureFrame();
    assertFrameBufferProjection(mounted, input, frame, {
      width: "12",
      height: "3",
      paddingLeft: 1,
    });
    return frame;
  } finally {
    mounted.unmount();
  }
}
