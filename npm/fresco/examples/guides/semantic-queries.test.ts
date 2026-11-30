import assert from "node:assert/strict";
import { getByRole, renderTui } from "@vizejs/fresco/testing";
import { test } from "vitest";
import { h } from "vue";

test("finds the save button", () => {
  const rendered = renderTui(() =>
    h("box", { "aria-role": "button", "aria-label": "Save draft" }, [h("text", { text: "Save" })]),
  );

  try {
    assert.equal(getByRole(rendered.root, "button", { name: "Save draft" }).type, "box");
    assert.equal(rendered.lastFrame(), "Save");
  } finally {
    rendered.unmount();
  }
});
