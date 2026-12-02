import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { array, object, parse, type Json, type ObjectValue } from "./lsp-session.ts";
export const sha256 = (value: string | Buffer): string =>
  createHash("sha256").update(value).digest("hex");
export interface ActionRequest {
  params: ObjectValue;
  legacyExpected: Json;
}
export interface Scenario {
  id: string;
  kind: "script" | "template" | "jsx";
  documentChanges: boolean;
  source: string;
  filename: string;
  languageId: string;
  requests: ActionRequest[];
}
export interface Cases {
  scenarios: Scenario[];
  config: string;
  pins: ObjectValue[];
}
export function loadCases(repo: string): Cases {
  const fixtureRoot = join(repo, "tests/_fixtures/differential/lsp");
  const pins: ObjectValue[] = [];
  const pinned = (relative: string, hash: string): string => {
    const body = readFileSync(join(fixtureRoot, relative));
    assert.equal(sha256(body), hash, relative);
    pins.push({
      path: `tests/_fixtures/differential/lsp/${relative}`,
      sha256: hash,
      bytes: body.length,
    });
    return body.toString("utf8");
  };
  const scriptSource = pinned(
    "script-lint-code-actions-9909/App.vue.txt",
    "41b44eede41d5dc643a98fca85c19261a326db77509159efe31b9b592bf589c0",
  );
  const config = pinned(
    "script-lint-code-actions-9909/vite.config.mjs.txt",
    "55162119963a60558044eb0c2850bc80444983c750b2ed69157f7955172f6b4e",
  );
  const scriptRequests = array(
    parse(
      pinned(
        "script-lint-code-actions-9909/responses.expected.json",
        "fdb4c46013e9d3b772c64c5e00d436073b4718c3e8d0beb1ab694577dc951bbd",
      ),
    ),
  ).map((value) => {
    const request = object(value);
    return { params: object(request.params), legacyExpected: request.result };
  });
  assert.equal(scriptRequests.length, 2);
  const templateSource = pinned(
    "code-action-diagnostics/App.vue.txt",
    "62fd7e6ed65c106e226a01f03cc24af84e6eddeef29c25d85a25cacf45939051",
  );
  const templateVersioned = array(
    parse(
      pinned(
        "versioned-template-suppression-6876/response.expected.json",
        "bce2dcaa05c3dd4ccafb070c5e78c470da9b46b8904e6b94e4f195411aba4ee1",
      ),
    ),
  );
  assert.equal(templateVersioned.length, 1);
  const templateAction = object(structuredClone(templateVersioned[0]));
  const templateEdit = object(templateAction.edit);
  const documentEdit = object(array(templateEdit.documentChanges)[0]);
  templateAction.edit = { changes: { "${workspace}/App.vue": documentEdit.edits } };
  const templateDiagnostic = array(templateAction.diagnostics)[0];
  const templateRequests: ActionRequest[] = [
    {
      params: {
        range: object(templateDiagnostic).range,
        context: { diagnostics: [templateDiagnostic], only: ["quickfix"] },
      },
      legacyExpected: [templateAction],
    },
  ];
  const jsxSource = 'const C = () => <div    class="a">x</div>;\n';
  const jsxOrigin = "tests/tooling/lsp-code-action-kinds.test.ts";
  const jsxTest = readFileSync(join(repo, jsxOrigin), "utf8");
  assert.ok(jsxTest.includes(jsxSource.replaceAll("\n", "\\n")), jsxOrigin);
  pins.push({
    path: jsxOrigin,
    sha256: sha256(jsxTest),
    inputOrigin:
      "Exact existing JSX quickfix input and authored expected edit; no new reporter witness claim.",
  });
  const gap = jsxSource.indexOf("    class=");
  assert.ok(gap > 0);
  const jsxRange = { start: { line: 0, character: gap }, end: { line: 0, character: gap + 4 } };
  const jsxRequests: ActionRequest[] = [
    {
      params: { range: jsxRange, context: { diagnostics: [], only: ["quickfix"] } },
      legacyExpected: [
        {
          title: "Fix: Replace multiple spaces with single space",
          kind: "quickfix",
          isPreferred: true,
          edit: { changes: { "${workspace}/CodeAction.tsx": [{ range: jsxRange, newText: " " }] } },
        },
      ],
    },
  ];
  const scenarios: Scenario[] = [];
  for (const documentChanges of [false, true]) {
    for (const crlf of [false, true]) {
      scenarios.push({
        id: `script-${crlf ? "crlf" : "lf"}-${documentChanges ? "versioned" : "legacy"}`,
        kind: "script",
        documentChanges,
        source: crlf ? scriptSource.replaceAll("\n", "\r\n") : scriptSource,
        filename: "App.vue",
        languageId: "vue",
        requests: scriptRequests,
      });
    }
    scenarios.push({
      id: `template-${documentChanges ? "versioned" : "legacy"}`,
      kind: "template",
      documentChanges,
      source: templateSource,
      filename: "App.vue",
      languageId: "vue",
      requests: templateRequests,
    });
    scenarios.push({
      id: `jsx-${documentChanges ? "document-changes-client" : "legacy"}`,
      kind: "jsx",
      documentChanges,
      source: jsxSource,
      filename: "CodeAction.tsx",
      languageId: "typescriptreact",
      requests: jsxRequests,
    });
  }
  return { scenarios, config, pins };
}
export function materialize(value: Json, workspaceUri: string): Json {
  if (typeof value === "string") return value.replaceAll("${workspace}", workspaceUri);
  if (Array.isArray(value)) return value.map((item) => materialize(item, workspaceUri));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key.replaceAll("${workspace}", workspaceUri),
        materialize(item, workspaceUri),
      ]),
    );
  return value;
}
export function expected(
  scenario: Scenario,
  request: ActionRequest,
  side: "base" | "head",
  workspaceUri: string,
  version: number,
): Json {
  const actions = array(materialize(structuredClone(request.legacyExpected), workspaceUri));
  const versioned =
    scenario.documentChanges &&
    (scenario.kind === "template" || (scenario.kind === "script" && side === "head"));
  for (const value of actions) {
    const action = object(value);
    const edit = object(action.edit);
    const changes = object(edit.changes);
    if (scenario.source.includes("\r\n")) {
      for (const edits of Object.values(changes))
        for (const candidate of array(edits)) {
          const candidateEdit = object(candidate);
          assert.equal(typeof candidateEdit.newText, "string");
          candidateEdit.newText = (candidateEdit.newText as string).replaceAll("\n", "\r\n");
        }
    }
    if (versioned) {
      const entries = Object.entries(changes);
      assert.equal(entries.length, 1);
      const [uri, edits] = entries[0];
      action.edit = { documentChanges: [{ textDocument: { uri, version }, edits }] };
    }
  }
  return actions;
}
