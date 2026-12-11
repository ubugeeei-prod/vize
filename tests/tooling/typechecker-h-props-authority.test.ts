import { recordedDiagnosticSuccessors } from "../differential/typechecker-diagnostic-successors.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sha256 } from "../differential/harness.mjs";
import { selectHPropsAuthority } from "../differential/typechecker-h-props.ts";
import { selectFixHistoryAuthorities } from "../differential/typechecker-fix-history.ts";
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
  const otherAuthorities = selectFixHistoryAuthorities(
    root,
    loaded.cases.map((row) => {
      const before = original(row);
      return row.pack === artDisplayPack
        ? selectArtDiagnosticAuthority(root, before)
        : row.pack === listenerEventPack
          ? selectListenerEventAuthority(root, before)
          : row.pack === pack
            ? selectHPropsAuthority(root, before)
            : before;
    }),
  );
  for (const row of loaded.cases.filter((item) => item.pack !== pack)) {
    const expected = otherAuthorities.find((item) => item.id === row.id);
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
  const diagnostics = recordedDiagnosticSuccessors({
    ...row,
    diagnostics: current.cases[0].diagnostics,
  }).diagnostics;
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
          "NoInfer<CounterInstance>",
          "CounterInstance",
        );
      },
    ],
    [
      "NoInfer type mutation",
      (c) => {
        c.cases[0].diagnostics[0].message = c.cases[0].diagnostics[0].message.replace(
          "NoInfer<CounterInstance>",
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

test("the finite selector refuses mutations of every authenticated 9855 boundary", async (t) => {
  const row = original(manifest.cases.find((item: TypecheckerCase) => item.pack === pack));
  const changes: [string, (directory: string) => void][] = [
    ["historical pack", (dir) => fs.appendFileSync(path.join(dir, pack, "cases.json"), " ")],
    [
      "component source",
      (dir) => fs.appendFileSync(path.join(dir, pack, "src/Counter.vue.txt"), " "),
    ],
    ["render source", (dir) => fs.appendFileSync(path.join(dir, pack, "src/render.ts.txt"), " ")],
    ["compiler config", (dir) => fs.appendFileSync(path.join(dir, pack, "tsconfig.json.txt"), " ")],
    [
      "manifest context",
      (dir) => {
        const changed = structuredClone(manifest);
        changed.cases.find((item: TypecheckerCase) => item.pack === pack).state = "unqualified";
        fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(changed));
      },
    ],
    ...["column33", "message", "type", "sourceRevision", "inputs", "count"].map(
      (field): [string, (directory: string) => void] => [
        `current reference ${field}`,
        (dir) => {
          const changed = structuredClone(current);
          if (field === "column33") changed.cases[0].diagnostics[1].column = 33;
          else if (field === "message") changed.cases[0].diagnostics[1].message = "unqualified";
          else if (field === "type") changed.cases[0].diagnostics[0].message = "NoInfer<Unknown>";
          else if (field === "sourceRevision") changed.sourceRevision = "0".repeat(40);
          else if (field === "inputs") changed.cases[0].inputs.reverse();
          else changed.cases[0].diagnostics.pop();
          fs.writeFileSync(path.join(dir, currentFile), JSON.stringify(changed));
        },
      ],
    ),
  ];
  for (const [name, mutate] of changes)
    await t.test(name, () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-h-props-authority-"));
      try {
        fs.copyFileSync(path.join(root, "manifest.json"), path.join(directory, "manifest.json"));
        fs.cpSync(path.join(root, pack), path.join(directory, pack), { recursive: true });
        mutate(directory);
        assert.throws(() => selectHPropsAuthority(directory, row));
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });
  for (const field of [
    "pack",
    "case",
    "sourceRevision",
    "id",
    "test",
    "targets",
    "inputs",
    "packReference",
    "diagnostics",
  ])
    await t.test(`requested ${field}`, () => {
      const changed = structuredClone(row);
      Object.assign(changed, { [field]: "unqualified" });
      assert.throws(() => selectHPropsAuthority(root, changed));
    });
  assert.deepEqual(row, original(row), "selection never rewrites the frozen historical request");
});
