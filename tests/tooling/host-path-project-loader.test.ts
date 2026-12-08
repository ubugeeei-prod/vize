import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  analysisHostPathLayout,
  codeRunHostPathLayout,
  hostPathLayoutForOriginalLaw,
  movedHostPathLayout,
  originalHostPathLayout,
} from "./support/host-path-project-loader.ts";

void test("the original full host source retains its original layout law", () => {
  assert.equal(hostPathLayoutForOriginalLaw(originalHostPathLayout), originalHostPathLayout);
});

void test("the frozen loader move retains its original layout law", () => {
  assert.equal(hostPathLayoutForOriginalLaw(movedHostPathLayout), originalHostPathLayout);
});

void test("the exact analysis-module successor reconstructs the original host law", () => {
  assert.equal(hostPathLayoutForOriginalLaw(analysisHostPathLayout), originalHostPathLayout);
});

void test("the exact code-run-module successor reconstructs the original host law", () => {
  const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const actual = {
    foundation: read("davinci/vize_l0/src/lib.rs"),
    host: read("crates/vize_carton/src/path.rs"),
    lowerPathExists: true,
    lower: read("davinci/vize_l0/src/path.rs"),
  };
  assert.deepEqual(actual, codeRunHostPathLayout);
  assert.equal(hostPathLayoutForOriginalLaw(actual), originalHostPathLayout);
});

void test("missing, mixed and unknown source layouts cannot acquire the historical host role", () => {
  for (const changed of [
    { ...originalHostPathLayout, lowerPathExists: true },
    { ...originalHostPathLayout, extra: "unknown" },
    { ...originalHostPathLayout, foundation: movedHostPathLayout.foundation },
    { ...movedHostPathLayout, lowerPathExists: false },
    { ...movedHostPathLayout, host: originalHostPathLayout.host },
    { ...movedHostPathLayout, lower: undefined },
    { ...movedHostPathLayout, extra: "unknown" },
    { ...movedHostPathLayout, host: `${movedHostPathLayout.host}\npub fn extra() {}\n` },
    {
      ...movedHostPathLayout,
      lower: movedHostPathLayout.lower?.replace("path.to_path_buf()", "PathBuf::new()"),
    },
    { ...movedHostPathLayout, foundation: `${movedHostPathLayout.foundation}\npub mod path;\n` },
    { ...analysisHostPathLayout, foundation: `// unrelated\n${analysisHostPathLayout.foundation}` },
    {
      ...analysisHostPathLayout,
      foundation: `${analysisHostPathLayout.foundation}\npub mod extra;\n`,
    },
    {
      ...analysisHostPathLayout,
      foundation: analysisHostPathLayout.foundation.replace("pub mod analysis;", "pub mod fact;"),
    },
    {
      ...analysisHostPathLayout,
      foundation: analysisHostPathLayout.foundation.replace("pub mod analysis;\n", ""),
    },
    { ...analysisHostPathLayout, host: originalHostPathLayout.host },
    { ...analysisHostPathLayout, lower: undefined },
    { ...analysisHostPathLayout, extra: "unknown" },
    { ...codeRunHostPathLayout, extra: "unknown" },
    { ...codeRunHostPathLayout, host: originalHostPathLayout.host },
    { ...codeRunHostPathLayout, lower: undefined },
    {
      ...codeRunHostPathLayout,
      foundation: `${codeRunHostPathLayout.foundation}\npub mod extra;\n`,
    },
  ]) {
    assert.throws(() => hostPathLayoutForOriginalLaw(changed), { name: "AssertionError" });
  }
});
