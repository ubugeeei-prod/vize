import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sha256 } from "../differential/harness.mjs";
import {
  artDisplayPack,
  selectArtDiagnosticAuthority,
} from "../differential/typechecker-art-display.ts";
import {
  listenerEventPack,
  selectListenerEventAuthority,
} from "../differential/typechecker-listener-events.ts";
import {
  loadTypecheckerManifest,
  validateWorkspaceTypecheckerCapture,
  type TypecheckerCase,
  type WorkspaceCapture,
} from "../differential/typechecker.ts";

const root = fileURLToPath(new URL("../_fixtures/differential/typechecker/", import.meta.url));
const pack = "component-render-h-props-9855";
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const currentFile = `${pack}/native-h-props-current.json`;
const current = JSON.parse(fs.readFileSync(path.join(root, currentFile), "utf8"));
const frozen = JSON.parse(fs.readFileSync(path.join(root, pack, "cases.json"), "utf8"));
const authority = {
  kind: "finite-component-render-h-props",
  reference: {
    path: currentFile,
    sha256: "feaba55d4a395e2f2a54e1117f505b57d88abf86b89b4947b257f63d192d9703",
  },
  sourceRevision: "463bb1ce6fa9ba3354a14314bfbb88d2404db05c",
  capture: { runId: 47488310702, jobId: 145575013946 },
  provider: { package: "@typescript/typescript-linux-x64", version: "7.0.2" },
};

function original(row: TypecheckerCase): TypecheckerCase {
  const authored = manifest.cases.find((item: TypecheckerCase) => item.id === row.id);
  const history = JSON.parse(fs.readFileSync(path.join(root, authored.packReference.path), "utf8"));
  return {
    ...structuredClone(authored),
    diagnostics: structuredClone(
      history.cases.find((item: { id: string }) => item.id === row.case).diagnostics,
    ),
  };
}

test("the 9855 successor selects the complete qualified row and preserves every other row", () => {
  const loaded = loadTypecheckerManifest(path.join(root, "manifest.json"));
  const selected = loaded.cases.filter((row) => row.pack === pack);
  assert.equal(selected.length, 1);
  assert.deepEqual(selected[0], {
    ...original(selected[0]),
    diagnostics: current.cases[0].diagnostics,
    diagnosticAuthority: authority,
  });
  assert.equal(
    sha256(fs.readFileSync(path.join(root, pack, "cases.json"))),
    "9e5bb91fd64abba40ee30ad3555af02d3b06c521f5ae09eee780f67f0caa4819",
  );
  for (const row of loaded.cases.filter((item) => item.pack !== pack)) {
    const before = original(row);
    const expected =
      row.pack === artDisplayPack
        ? selectArtDiagnosticAuthority(root, before)
        : row.pack === listenerEventPack
          ? selectListenerEventAuthority(root, before)
          : before;
    assert.deepEqual(row, expected, `unrelated entire row remains unchanged: ${row.id}`);
  }
});

// Only this metadata envelope is synthetic. The exact ordered diagnostic vector
// comes from the recorded 463bb workspace capture; this test claims no new
// native execution, provider qualification, or full-workspace execution credit.
const receipt = Buffer.from("synthetic 9855 capture replay envelope; no native execution credit");
const binarySha256 = sha256(receipt);
function replay(): WorkspaceCapture {
  const row = manifest.cases.find((item: TypecheckerCase) => item.pack === pack);
  const diagnostics = structuredClone(current.cases[0].diagnostics);
  const projectRoot = "/synthetic/9855-replay";
  return {
    schema: "vize.typechecker-fixture-observation",
    version: 2,
    kind: "full-workspace",
    pack,
    test: row.test,
    fixturePackSha256: row.packReference.sha256,
    workspaceReceiptSha256: sha256(receipt),
    binarySha256,
    binaryPath: "/synthetic/9855-binary",
    missingFields: ["end", "relatedInformation", "raw backend diagnostics"],
    matchedContract: "batch-start-diagnostics-v1",
    unbaselinedFields: ["diagnostics[].blockType", "exitCode", "success"],
    cases: [
      {
        id: row.case,
        projectRoot,
        inputs: row.inputs.map((input: { file: string; sha256: string }) => ({
          file: input.file,
          sha256: input.sha256,
        })),
        diagnostics,
        publicResult: {
          exitCode: 1,
          success: false,
          diagnostics: diagnostics.map((d: (typeof diagnostics)[number]) => ({
            ...d,
            file: `${projectRoot}/${d.file}`,
            line: d.line - 1,
            column: d.column - 1,
            blockType: null,
          })),
        },
      },
    ],
  };
}

test("canonical workspace capture validation accepts the qualified vector and rejects diagnostic mutations", async (t) => {
  const loaded = loadTypecheckerManifest(path.join(root, "manifest.json"));
  const actual = replay();
  assert.deepEqual(
    validateWorkspaceTypecheckerCapture(loaded, actual, { receipt, binarySha256 }),
    actual,
  );
  const mutations: [string, (capture: WorkspaceCapture) => void][] = [
    [
      "historical column 33",
      (c) => {
        c.cases[0].diagnostics[1].column = 33;
      },
    ],
    [
      "historical whole vector",
      (c) => {
        c.cases[0].diagnostics = structuredClone(frozen.cases[0].diagnostics);
      },
    ],
    [
      "historical expanded instance message",
      (c) => {
        c.cases[0].diagnostics[0].message = frozen.cases[0].diagnostics[0].message;
      },
    ],
    [
      "NoInfer removal",
      (c) => {
        c.cases[0].diagnostics[0].message = c.cases[0].diagnostics[0].message.replace(
          "NoInfer<$ComponentInstance>",
          "$ComponentInstance",
        );
      },
    ],
    [
      "NoInfer type mutation",
      (c) => {
        c.cases[0].diagnostics[0].message = c.cases[0].diagnostics[0].message.replace(
          "NoInfer<$ComponentInstance>",
          "NoInfer<Props>",
        );
      },
    ],
    [
      "wrong property type",
      (c) => {
        c.cases[0].diagnostics[1].message = "Type 'string' is not assignable to type 'boolean'.";
      },
    ],
    [
      "unreviewed message",
      (c) => {
        c.cases[0].diagnostics[1].message = "unreviewed";
      },
    ],
    [
      "file",
      (c) => {
        c.cases[0].diagnostics[1].file = "src/other.ts";
      },
    ],
    [
      "line",
      (c) => {
        c.cases[0].diagnostics[1].line++;
      },
    ],
    [
      "severity",
      (c) => {
        c.cases[0].diagnostics[1].severity = 2;
      },
    ],
    [
      "code",
      (c) => {
        c.cases[0].diagnostics[1].code = 2322;
      },
    ],
    [
      "count",
      (c) => {
        c.cases[0].diagnostics.pop();
      },
    ],
    [
      "order",
      (c) => {
        c.cases[0].diagnostics.reverse();
      },
    ],
    [
      "input digest",
      (c) => {
        c.cases[0].inputs[0].sha256 = "0".repeat(64);
      },
    ],
  ];
  for (const [name, mutate] of mutations)
    await t.test(name, () => {
      const changed = replay();
      mutate(changed);
      const item = changed.cases[0];
      // Preserve public-result parity so the canonical expected vector, rather
      // than an unrelated envelope inconsistency, rejects each mutation.
      item.publicResult.diagnostics = item.diagnostics.map((d) => ({
        ...d,
        file: `${item.projectRoot}/${d.file}`,
        line: d.line - 1,
        column: d.column - 1,
        blockType: null,
      }));
      assert.throws(() =>
        validateWorkspaceTypecheckerCapture(loaded, changed, { receipt, binarySha256 }),
      );
    });
});
