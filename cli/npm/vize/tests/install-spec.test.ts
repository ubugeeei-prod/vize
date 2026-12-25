import assert from "node:assert/strict";

import { test } from "vite-plus/test";

import { installSpec } from "../src/install-spec.ts";

test("a prerelease CLI installs its own release and leaves other packages alone", () => {
  const specs = (version: string): string[] =>
    ["vize", "@vizejs/vite-plugin", "oxlint", "oxlint-plugin-vize"].map((name) =>
      installSpec(name, version),
    );
  assert.deepEqual(specs("1.0.0-alpha.1"), [
    "vize@1.0.0-alpha.1",
    "@vizejs/vite-plugin@1.0.0-alpha.1",
    "oxlint",
    "oxlint-plugin-vize@1.0.0-alpha.1",
  ]);
  assert.deepEqual(specs("1.0.0"), ["vize", "@vizejs/vite-plugin", "oxlint", "oxlint-plugin-vize"]);
});
