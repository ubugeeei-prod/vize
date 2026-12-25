import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
  JSX_STYLE_OPT_OUT_IDS,
  JSX_STYLE_OPT_OUT_SOURCE,
  loadJsxStyleOptOut,
} from "../differential/lsp-jsx-style-opt-out.ts";
import { loadLspManifest } from "../differential/lsp-manifest.ts";

const loaded = loadLspManifest(
  new URL("../_fixtures/differential/lsp/manifest.json", import.meta.url).pathname,
);
const cases = loaded.cases.filter((fixture) => JSX_STYLE_OPT_OUT_IDS.has(fixture.id));

test("both original JSX profiles retain complete null completion and hover observations", () => {
  assert.equal(cases.length, 2);
  const witness = fs.readFileSync(
    new URL("../../language_tools/server/src/server/handlers/tests/css.rs", import.meta.url),
    "utf8",
  );
  assert(witness.includes(`let source = r#"${JSX_STYLE_OPT_OUT_SOURCE}"#;`));
  for (const fixture of cases) {
    assert.equal(fixture.files[0]?.bytes.toString("utf8"), JSX_STYLE_OPT_OUT_SOURCE);
    assert.equal(fixture.data.languageId, "typescriptreact");
    assert.deepEqual(
      fixture.requests.map(({ method, result }) => ({ method, result })),
      [
        { method: "textDocument/completion", result: null },
        { method: "textDocument/hover", result: null },
      ],
    );
    assert.deepEqual(
      loadJsxStyleOptOut(fixture.data, fixture.files, fixture.requests),
      fixture.requests,
    );
  }
});

test("opt-out authority rejects changed profiles inputs positions and whole responses", () => {
  for (const fixture of cases) {
    for (const data of [
      { ...fixture.data, id: "lsp/regression/foreign" },
      { ...fixture.data, languageId: "vue" as const },
      {
        ...fixture.data,
        initializationOptions: { ...fixture.data.initializationOptions, hover: false },
      },
    ])
      assert.throws(
        () => loadJsxStyleOptOut(data, fixture.files, fixture.requests),
        assert.AssertionError,
      );
    assert.throws(
      () =>
        loadJsxStyleOptOut(
          fixture.data,
          [{ ...fixture.files[0]!, bytes: Buffer.from(JSX_STYLE_OPT_OUT_SOURCE + "\n") }],
          fixture.requests,
        ),
      assert.AssertionError,
    );
    for (const expected of [
      fixture.requests.slice(0, 1),
      fixture.requests.map((request) => ({ ...request, result: [] })),
      fixture.requests.map((request) => ({
        ...request,
        params: { position: { line: 0, character: 0 } },
      })),
      fixture.requests.map((request) => ({ ...request, method: "textDocument/definition" })),
    ])
      assert.throws(
        () => loadJsxStyleOptOut(fixture.data, fixture.files, expected),
        assert.AssertionError,
      );
  }
});
