import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { targetCompilerVapor, vueVaporTargetVersion } from "./support/vue-vapor-release.mjs";

const fromUi = createRequire(new URL("../../ui/core/package.json", import.meta.url));
const fromStableVue = createRequire(fromUi.resolve("vue/package.json"));
const stableSfc = fromStableVue("@vue/compiler-sfc");

function packet(relative: string) {
  const text = readFileSync(
    new URL(`../_fixtures/differential/compiler/${relative}`, import.meta.url),
    "utf8",
  );
  return parsePacket(text);
}

function parsePacket(text: string) {
  const [header, body] = text.split("--- INPUT ---\n");
  const [input, output] = body!.split("\n--- OUTPUT ---\n");
  assert.ok(header && input && output, "complete successor packet");
  return { input: input.trim(), output: output.trim() };
}

test("the current Vapor coverage authority keeps the supported compiler's else-if shape", () => {
  assert.equal(vueVaporTargetVersion, "3.6.0-rc.17");
  const current = packet("vapor-else-if-shapes/coverage-successor.snap");
  const errors: unknown[] = [];
  const official = targetCompilerVapor.compile(current.input, {
    mode: "module",
    prefixIdentifiers: true,
    onError: (error: unknown) => errors.push(error),
  });
  assert.deepEqual(errors, []);
  const outer = (code: string) => {
    const flags = /\), (\d+) \/\* TRUE_SINGLE_ROOT, FALSE_ELSE_IF[^*]*\*\/\)/u.exec(code);
    assert.ok(flags, "outer createIf explicitly describes an else-if false branch");
    return Number(flags[1]) & 15;
  };
  assert.equal(outer(current.output), outer(official.code));
  assert.equal(outer(current.output), 13);
  const history = readFileSync(new URL("../expected/vapor/v-if.snap", import.meta.url), "utf8");
  const historical = parsePacket(
    history.split("\n===\n").find((block) => block.startsWith("name: v-if/v-else-if/v-else\n"))!,
  );
  assert.equal(current.input, historical.input);
  const expected = historical.output.replace(
    /\), 5 \/\* TRUE_SINGLE_ROOT, FALSE_SINGLE_ROOT \*\/\)\n  return n0/u,
    `), ${outer(official.code)} /* TRUE_SINGLE_ROOT, FALSE_ELSE_IF */)\n  return n0`,
  );
  assert.notEqual(expected, historical.output, "only the original outer shape changes");
  assert.equal(current.output, expected, "every other historical output byte stays exact");
});

test("the current SFC coverage authority preserves unimported generic-call uncertainty", () => {
  assert.equal(fromStableVue("@vue/compiler-sfc/package.json").version, "3.5.35");
  const current = packet("setup-binding-kinds-12404/array-as-const-coverage-successor.snap");
  const { descriptor, errors } = stableSfc.parse(current.input, { filename: "test.vue" });
  assert.deepEqual(errors, []);
  const official = stableSfc.compileScript(descriptor, {
    id: "test.vue",
    inlineTemplate: true,
    templateOptions: { compilerOptions: { mode: "module" } },
  });
  assert.equal(official.bindings.sortType, "setup-maybe-ref");
  assert.equal(
    current.output,
    official.content.trim(),
    "complete independent stable compiler output",
  );
  assert.match(current.output, /_unref\(sortType\)/u);
  assert.doesNotMatch(current.output, /sortType\.value/u);
});
