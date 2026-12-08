import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { combinedCompilerSuccessor } from "../differential/compiler-api-manifest.ts";

const archived = JSON.parse(
  fs.readFileSync(
    new URL(
      "../../crates/vize_atelier_sfc/tests/fixtures/fix-history/props-default-type-diagnostic.expected.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

void test("combined successor retains the complete invocation and located diagnostic context", () => {
  const candidate = structuredClone(archived);
  assert.deepEqual(combinedCompilerSuccessor(archived, candidate), candidate);
  for (const mutate of [
    (value: typeof candidate) => {
      value.options.compileOptions.script.props_destructure = "True";
    },
    (value: typeof candidate) => {
      value.entrypoint = "different";
    },
    (value: typeof candidate) => {
      value.locatedResult = null;
    },
    (value: typeof candidate) => {
      value.compileResult = { Ok: { code: "only code" } };
    },
    (value: typeof candidate) => {
      value.compileResult = null;
    },
  ]) {
    const forged = structuredClone(candidate);
    mutate(forged);
    assert.throws(() => combinedCompilerSuccessor(archived, forged));
  }
});

void test("pinned official Vue accepts the False JavaScript default and rejects it in reactive modes", () => {
  const evidence = JSON.parse(
    fs.readFileSync(
      new URL(
        "../_fixtures/differential/compiler/props-destructure-disabled/official-vue3.5.42.json.txt",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const source = fs.readFileSync(
    new URL(
      "../../crates/vize_atelier_sfc/tests/fixtures/fix-history/props-default-type-diagnostic.input.txt",
      import.meta.url,
    ),
    "utf8",
  );
  assert.equal(evidence.version, "3.5.42");
  assert.equal(evidence.source, source);
  assert.deepEqual(
    evidence.observations.map((row: { options: unknown }) => row.options),
    [{ propsDestructure: false }, { propsDestructure: true }, {}],
  );
  assert.equal(evidence.observations[0].result.error, null);
  assert.match(evidence.observations[0].result.code, /const \{ count = "zero" \} = __props/);
  for (const row of evidence.observations.slice(1))
    assert.match(row.result.error, /Default value of prop "count" does not match declared type/);
});
