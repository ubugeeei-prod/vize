import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { withoutHostRuntimeReferences } from "./support/davinci-host-imports.ts";
import { jsRuntimeHostCallers } from "./support/davinci-js-runtime-host-imports.ts";

const hostImport = "use vize_carton::js_runtime::JsRuntime;";
const forbidden = /\bvize_carton\b/u;

test("only the callers that start project code may import the JavaScript runtime", () => {
  for (const file of jsRuntimeHostCallers) {
    const source = readFileSync(new URL("../../" + file, import.meta.url), "utf8");
    assert.doesNotMatch(withoutHostRuntimeReferences(source, file), forbidden, file);
    for (const extra of [
      hostImport,
      "use vize_carton::String;",
      "use vize_carton::js_runtime::*;",
      "vize_carton::js_runtime::JsRuntime::find();",
    ]) {
      assert.match(withoutHostRuntimeReferences(source + "\n" + extra, file), forbidden, extra);
    }
  }
  for (const file of ["davinci/vize_l0/src/lib.rs", "crates/vize/src/commands/unreviewed.rs"]) {
    assert.match(withoutHostRuntimeReferences(hostImport, file), forbidden, file);
  }
});
