/** Run the modules that the Markdown guide displays; Vitest runs the testing guide itself. */
import assert from "node:assert/strict";

import { Markdown } from "@vizejs/fresco";
import { findNodes, renderTui } from "@vizejs/fresco/testing";
import { test } from "vitest";
import { h } from "vue";

import MarkdownExample from "./markdown-example.vue";
import { noteProvider } from "./note-provider.js";

test("the Markdown guide renders its source and extends the quote family", () => {
  const example = renderTui(() => h(MarkdownExample));
  const extended = renderTui(() =>
    h(Markdown, { source: "# Built in\n\n> Build ready.", providers: [noteProvider] }),
  );
  try {
    assert.equal(
      example.lastFrame(),
      "# Build status\n• [x] Typecheck\n• [ ] Publish\nRead the release policy (https://example.test/releases).",
    );
    assert.equal(extended.lastFrame(), "# Built in\nNOTE: Build ready.");
    const [note] = findNodes(extended.root, ({ props }) => props.text === "NOTE: Build ready.");
    assert.equal(note?.props.fg, "yellow");
    assert.equal(note?.props.bold, true);
  } finally {
    example.unmount();
    extended.unmount();
  }
});
