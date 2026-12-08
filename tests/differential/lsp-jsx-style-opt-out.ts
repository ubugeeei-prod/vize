import assert from "node:assert/strict";
import type { FixtureData, LspFixture } from "./lsp-types.ts";

export const JSX_STYLE_OPT_OUT_IDS = new Set([
  "lsp/regression/jsx-style-opt-out-14488-jsx",
  "lsp/regression/jsx-style-opt-out-14488-tsx",
]);
export const JSX_STYLE_OPT_OUT_SOURCE =
  'export default () => <style>{".a { color: red }"}</style>;';

// Null is the complete original response here, not a missing completion list.
// Restrict this interpretation to the two authored disabled-JSX profiles.
export function loadJsxStyleOptOut(
  data: FixtureData,
  files: { runtimePath: string; bytes: Buffer }[],
  expected: unknown,
): LspFixture["requests"] {
  assert(JSX_STYLE_OPT_OUT_IDS.has(data.id));
  const extension = data.id.endsWith("-jsx") ? "jsx" : "tsx";
  assert.equal(data.entry, `Styled.${extension}`);
  assert.equal(data.languageId, "typescriptreact");
  assert.equal(data.method, "textDocument/completion");
  assert.equal(files.length, 1);
  assert.equal(files[0]?.runtimePath, data.entry);
  assert.equal(files[0]?.bytes.toString("utf8"), JSX_STYLE_OPT_OUT_SOURCE);
  assert.deepEqual(data.initializationOptions, {
    completion: true,
    hover: true,
    typecheck: true,
    lint: false,
  });
  const position = { line: 0, character: JSX_STYLE_OPT_OUT_SOURCE.indexOf("color") + 3 };
  const requests = [
    { method: "textDocument/completion", params: { position }, result: null },
    { method: "textDocument/hover", params: { position }, result: null },
  ];
  assert.deepEqual(
    expected,
    requests,
    "complete original opt-out request/response vector required",
  );
  return requests;
}
