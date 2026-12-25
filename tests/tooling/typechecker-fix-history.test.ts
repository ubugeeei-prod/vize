import { recordedDiagnosticSuccessors } from "../differential/typechecker-diagnostic-successors.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { sha256 } from "../differential/harness.mjs";
import { selectFixHistoryAuthorities } from "../differential/typechecker-fix-history.ts";
import {
  loadTypecheckerManifest,
  validateWorkspaceTypecheckerCapture,
  workspaceTypecheckerReport,
  type TypecheckerCase,
  type WorkspaceCapture,
} from "../differential/typechecker.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const root = path.join(repo, "tests/_fixtures/differential/typechecker");
const loaded = loadTypecheckerManifest(path.join(root, "manifest.json"));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const recordPath = "tests/_fixtures/tooling/lazy-constructor-return-fix-history/record.json";
const producerPath = "typechecker/typechecker/src/virtual_ts/generator/component_constructors.rs";
const record = JSON.parse(fs.readFileSync(path.join(repo, recordPath), "utf8"));
const affected = loaded.cases.filter(
  (row) => row.diagnosticAuthority?.kind === "finite-fix-history",
);
const packs = [...new Set(affected.map((row) => row.pack))];
function historical(): TypecheckerCase[] {
  return loaded.cases.map((fixture) => {
    if (fixture.diagnosticAuthority?.kind !== "finite-fix-history") return structuredClone(fixture);
    const { diagnosticAuthority: _authority, ...row } = fixture;
    return {
      ...structuredClone(row),
      diagnostics: JSON.parse(
        fs.readFileSync(path.join(root, row.packReference.path), "utf8"),
      ).cases.find((item: { id: string }) => item.id === row.case).diagnostics,
    };
  });
}
const before = historical();
function sandbox(t: { after: (callback: () => void) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-fix-history-authority-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fixtureRoot = path.join(dir, "fixtures"),
    authorityRoot = path.join(dir, "authority");
  fs.mkdirSync(fixtureRoot);
  fs.copyFileSync(path.join(root, "manifest.json"), path.join(fixtureRoot, "manifest.json"));
  for (const pack of packs)
    fs.cpSync(path.join(root, pack), path.join(fixtureRoot, pack), { recursive: true });
  for (const file of [recordPath, producerPath]) {
    fs.mkdirSync(path.dirname(path.join(authorityRoot, file)), { recursive: true });
    fs.copyFileSync(path.join(repo, file), path.join(authorityRoot, file));
  }
  return { fixtureRoot, authorityRoot };
}

test("the complete manifest adds seven approved histories and retains the h props authority without native qualification", () => {
  const original = structuredClone(before),
    selected = selectFixHistoryAuthorities(root, original);
  assert.deepEqual(original, before, "historical diagnostics are never rewritten");
  assert.equal(selected.length, loaded.cases.length);
  assert.equal(affected.length, 7);
  for (const [index, current] of selected.entries()) {
    const expected = affected.find((row) => row.id === current.id);
    if (!expected) assert.equal(current, original[index]);
    else {
      assert.deepEqual(current, expected);
      assert.equal(current.adapters.native, null);
      assert(current.diagnosticAuthority?.kind === "finite-fix-history");
      assert.equal(current.diagnosticAuthority.qualificationCredit, false);
    }
  }
  for (const row of record.cases) {
    const current = loaded.cases.find((item) => item.pack === row.pack && item.case === row.case)!;
    assert.deepEqual(current.diagnostics, row.currentDiagnostics);
    if (row.pack === "component-render-h-props-9855")
      assert.equal(current.diagnosticAuthority?.kind, "finite-component-render-h-props");
  }
  assert.deepEqual(
    affected.find((row) => row.pack === "template-key-expression-typing-4240")!.diagnostics,
    JSON.parse(
      fs.readFileSync(
        path.join(root, "template-key-expression-typing-4240/reserved-component-keys-current.json"),
        "utf8",
      ),
    ),
  );
});

test("the selector rejects changed packs, authored inputs, producer and execution context", async (t) => {
  const files = new Set(
    affected.flatMap((row) => [row.packReference.path, ...row.inputs.map((input) => input.path)]),
  );
  files.add("template-key-expression-typing-4240/reserved-component-keys-current.json");
  for (const file of files)
    await t.test(file, (t) => {
      const { fixtureRoot, authorityRoot } = sandbox(t);
      fs.appendFileSync(path.join(fixtureRoot, file), " ");
      assert.throws(() => selectFixHistoryAuthorities(fixtureRoot, before, authorityRoot));
    });
  for (const file of [recordPath, producerPath])
    await t.test(file, (t) => {
      const { fixtureRoot, authorityRoot } = sandbox(t);
      fs.appendFileSync(path.join(authorityRoot, file), " ");
      assert.throws(() => selectFixHistoryAuthorities(fixtureRoot, before, authorityRoot));
    });
  await t.test("manifest execution context", (t) => {
    const { fixtureRoot, authorityRoot } = sandbox(t),
      changed = structuredClone(manifest);
    changed.cases.find((row: TypecheckerCase) => row.id === affected[0].id).adapters.native =
      "unearned";
    fs.writeFileSync(path.join(fixtureRoot, "manifest.json"), JSON.stringify(changed));
    assert.throws(() => selectFixHistoryAuthorities(fixtureRoot, before, authorityRoot));
  });
  for (const field of [
    "test",
    "sourceRevision",
    "checkerOptions",
    "targets",
    "diagnostics",
    "packReference",
    "case",
    "id",
  ])
    await t.test(`requested ${field}`, () => {
      const changed = structuredClone(before);
      Object.assign(
        changed.find((row) => row.id === affected[0].id)!,
        { [field]: "unreviewed" },
      );
      assert.throws(() => selectFixHistoryAuthorities(root, changed));
    });
  for (const field of ["diagnostics", "diagnosticAuthority"])
    await t.test(`delegated h props ${field}`, () => {
      const changed = structuredClone(before);
      Object.assign(
        changed.find((row) => row.pack === "component-render-h-props-9855")!,
        { [field]: "unreviewed" },
      );
      assert.throws(() => selectFixHistoryAuthorities(root, changed));
    });
});

test("a full capture join retains authority and rejects stale or altered complete diagnostics", () => {
  const receipt = Buffer.from("synthetic protocol control; no execution qualification"),
    binarySha256 = sha256(receipt);
  const captures = [...new Set(loaded.cases.map((row) => row.pack))].map(
    (pack): WorkspaceCapture => {
      const fixtures = loaded.cases.filter((row) => row.pack === pack);
      return {
        schema: "vize.typechecker-fixture-observation",
        version: 2,
        kind: "full-workspace",
        pack,
        test: fixtures[0].test,
        fixturePackSha256: fixtures[0].packReference.sha256,
        workspaceReceiptSha256: sha256(receipt),
        binarySha256,
        binaryPath: "/synthetic/control",
        missingFields: ["end", "relatedInformation", "raw backend diagnostics"],
        matchedContract: "batch-start-diagnostics-v1",
        unbaselinedFields: ["diagnostics[].blockType", "exitCode", "success"],
        cases: fixtures.map((row) => ({
          id: row.case,
          projectRoot: "/synthetic/project",
          inputs: row.inputs.map(({ file, sha256 }) => ({ file, sha256 })),
          diagnostics: recordedDiagnosticSuccessors(row).diagnostics,
          publicResult: {
            exitCode: row.diagnostics.length ? 1 : 0,
            success: row.diagnostics.length === 0,
            diagnostics: recordedDiagnosticSuccessors(row).diagnostics.map((diagnostic) => ({
              ...diagnostic,
              file: `/synthetic/project/${diagnostic.file}`,
              line: diagnostic.line - 1,
              column: diagnostic.column - 1,
              blockType: null,
            })),
          },
        })),
      };
    },
  );
  for (const capture of captures)
    validateWorkspaceTypecheckerCapture(loaded, capture, { receipt, binarySha256 });
  const report = workspaceTypecheckerReport(loaded, captures, "1".repeat(40));
  for (const row of affected) {
    assert.deepEqual(
      report.rows.find((item) => item.id === row.id)!.legacy.diagnosticAuthority,
      row.diagnosticAuthority,
    );
    const capture = captures.find((item) => item.pack === row.pack)!;
    for (const mutate of [
      (item: WorkspaceCapture["cases"][number]) => {
        item.diagnostics = structuredClone(before.find((old) => old.id === row.id)!.diagnostics);
      },
      (item: WorkspaceCapture["cases"][number]) => {
        item.diagnostics[0].column++;
      },
      (item: WorkspaceCapture["cases"][number]) => {
        item.diagnostics[0].message += "unreviewed";
      },
      (item: WorkspaceCapture["cases"][number]) => {
        item.diagnostics.pop();
      },
      (item: WorkspaceCapture["cases"][number]) => {
        item.publicResult.diagnostics[0].message += "unreviewed";
      },
    ]) {
      const changed = structuredClone(capture);
      mutate(changed.cases.find((item) => item.id === row.case)!);
      assert.throws(() =>
        validateWorkspaceTypecheckerCapture(loaded, changed, { receipt, binarySha256 }),
      );
    }
    if (row.diagnostics.length > 1) {
      const changed = structuredClone(capture);
      changed.cases.find((item) => item.id === row.case)!.diagnostics.reverse();
      assert.throws(() =>
        validateWorkspaceTypecheckerCapture(loaded, changed, { receipt, binarySha256 }),
      );
    }
  }
});
