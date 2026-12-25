import assert from "node:assert/strict";
import { TextInput } from "@vizejs/fresco";
import { renderTui } from "@vizejs/fresco/testing";
import { test } from "vitest";
import { h, ref } from "vue";

test("records controlled input and its projections", async () => {
  const value = ref("");
  const updates: string[] = [];
  const rendered = renderTui(() =>
    h(TextInput, {
      modelValue: value.value,
      focused: true,
      "onUpdate:modelValue": (next: string) => {
        updates.push(next);
        value.value = next;
      },
    }),
  );
  try {
    await rendered.input.text("hello");
    assert.equal(value.value, "hello");
    assert.deepEqual(updates, ["h", "he", "hel", "hell", "hello"]);
    assert.equal(rendered.lastFrame(), "hello");
    const frame = rendered.frameSnapshot();
    assert.equal(frame.protocolNodes[0]?.nodeType, "root");
    const input = frame.protocolNodes.find((node) => node.nodeType === "input");
    assert.equal(input?.value, "hello");
    assert.equal(frame.screenReaderOutput, "hello");
  } finally {
    rendered.unmount();
  }
});
