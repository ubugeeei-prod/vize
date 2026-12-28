import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

type Diagnostic = { code: number; start: number; end: number; message: string };
type Fixture = {
  version: string;
  cases: { source: string; dom: Diagnostic[]; ssr: Diagnostic[] }[];
};
type CompilerError = {
  code: number;
  loc: { start: { offset: number }; end: { offset: number } };
  message: string;
};

const fixture: Fixture = JSON.parse(
  fs.readFileSync(
    new URL("../_fixtures/differential/compiler/malformed-bind-15183/cases.json", import.meta.url),
    "utf8",
  ),
);
const ui = createRequire(new URL("../../ui/core/package.json", import.meta.url));
const vue = createRequire(ui.resolve("vue/package.json"));

test("official Vue DOM and SSR malformed-bind diagnostics retain the pinned vectors", () => {
  assert.equal(vue("vue/package.json").version, fixture.version);
  assert.equal(vue("@vue/compiler-dom/package.json").version, fixture.version);
  assert.equal(vue("@vue/compiler-ssr/package.json").version, fixture.version);
  for (const [target, compiler] of [
    ["dom", vue("@vue/compiler-dom")],
    ["ssr", vue("@vue/compiler-ssr")],
  ] as const) {
    for (const entry of fixture.cases) {
      const errors: Diagnostic[] = [];
      compiler.compile(entry.source, {
        mode: "module",
        onError(error: CompilerError) {
          errors.push({
            code: error.code,
            start: error.loc.start.offset,
            end: error.loc.end.offset,
            message: error.message,
          });
        },
      });
      assert.deepEqual(errors, entry[target], `${target}: ${entry.source}`);
    }
  }
});
