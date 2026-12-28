import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

type Diagnostic = { code: number; start: number | null; end: number | null; message: string };
type Fixture = {
  version: string;
  cases: { source: string; dom: Diagnostic[]; ssr: Diagnostic[] }[];
};
type CompilerError = {
  code: number;
  loc?: { start: { offset: number }; end: { offset: number } };
  message: string;
};

const fixture: Fixture = JSON.parse(
  fs.readFileSync(
    new URL("../_fixtures/differential/compiler/malformed-bind-15183/cases.json", import.meta.url),
    "utf8",
  ),
);
const directives: Fixture = JSON.parse(
  fs.readFileSync(
    new URL(
      "../_fixtures/differential/compiler/malformed-bind-15183/events-and-show.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const ui = createRequire(new URL("../../ui/core/package.json", import.meta.url));
const vue = createRequire(ui.resolve("vue/package.json"));

test("official Vue DOM and SSR directive diagnostics retain the pinned vectors", () => {
  assert.equal(directives.version, fixture.version);
  assert.equal(vue("vue/package.json").version, fixture.version);
  assert.equal(vue("@vue/compiler-dom/package.json").version, fixture.version);
  assert.equal(vue("@vue/compiler-ssr/package.json").version, fixture.version);
  for (const [target, compiler] of [
    ["dom", vue("@vue/compiler-dom")],
    ["ssr", vue("@vue/compiler-ssr")],
  ] as const) {
    for (const entry of [...fixture.cases, ...directives.cases]) {
      const errors: Diagnostic[] = [];
      let missingShow: CompilerError | undefined;
      try {
        compiler.compile(entry.source, {
          mode: "module",
          onError(error: CompilerError) {
            errors.push({
              code: error.code,
              start: error.loc?.start.offset ?? null,
              end: error.loc?.end.offset ?? null,
              message: error.message,
            });
            // Vue SSR tries to dereference the absent expression if resumed.
            if (target === "ssr" && error.code === 62) {
              missingShow = error;
              throw error;
            }
          },
        });
      } catch (error) {
        if (!missingShow || error !== missingShow) throw error;
      }
      assert.deepEqual(errors, entry[target], `${target}: ${entry.source}`);
    }
  }
});
