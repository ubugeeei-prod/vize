import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { recordedDiagnosticSuccessors } from "../differential/typechecker-diagnostic-successors.ts";
import { loadTypecheckerManifest } from "../differential/typechecker.ts";

const repo = path.resolve(import.meta.dirname, "../..");
const loaded = loadTypecheckerManifest(
  path.join(repo, "tests/_fixtures/differential/typechecker/manifest.json"),
);
const rust = fs.readFileSync(
  path.join(repo, "typechecker/typechecker/tests/support/fix_history_runner/authored_display.rs"),
  "utf8",
);
const records = [
  ...rust.matchAll(
    /\(\s*"(tests\/_fixtures\/tooling\/[^"]+)",\s*"([a-f0-9]{64})",\s*"(vize\.[^"]+)",\s*\)/gu,
  ),
].map(([, file, digest]) => ({ path: file, sha256: digest }));
assert.equal(records.length, 11, "every original Rust display authority is accounted for");

test("current diagnostic expectations join every exact Rust successor without mutating originals or earning native credit", () => {
  const original = structuredClone(loaded.cases);
  const applied = new Map<string, { path: string; sha256: string }>();
  const planned = new Set<string>();
  for (const reference of records) {
    const record = JSON.parse(fs.readFileSync(path.join(repo, reference.path), "utf8"));
    for (const row of record.cases) planned.add(`${row.pack}/${row.case}`);
  }
  const slotRecord = {
    path: "tests/_fixtures/tooling/public-slot-instance-6027-diagnostics.json",
    sha256: "dfb8df77fe2d5a16294a378eefcb1240610ee7d7c12ca12845ad3caf911ecec9",
  };
  const slots = JSON.parse(fs.readFileSync(path.join(repo, slotRecord.path), "utf8"));
  const slotPack = "public-instance-contract-alignment-6027";
  for (const name of Object.keys(slots.cases)) planned.add(slotPack + "/" + name);
  const observed = new Set<string>();
  for (const fixture of loaded.cases) {
    const current = recordedDiagnosticSuccessors(fixture);
    assert.equal(current.qualificationCredit, false);
    assert.equal(current.diagnostics.length, fixture.diagnostics.length);
    for (const [index, diagnostic] of current.diagnostics.entries()) {
      const change =
        fixture.pack === slotPack &&
        slots.cases[fixture.case]?.find((entry: { index: number }) => entry.index === index);
      if (change) {
        assert.deepEqual(diagnostic, change.after);
        assert.deepEqual(
          { ...fixture.diagnostics[index], message: change.before.message },
          change.before,
        );
        continue;
      }
      assert.deepEqual(
        { ...diagnostic, message: fixture.diagnostics[index].message },
        fixture.diagnostics[index],
      );
    }
    if (current.references.length) observed.add(`${fixture.pack}/${fixture.case}`);
    for (const reference of current.references) applied.set(reference.path, reference);
  }
  assert.deepEqual(
    [...applied.values()].sort((a, b) => a.path.localeCompare(b.path)),
    [...records, slotRecord].sort((a, b) => a.path.localeCompare(b.path)),
  );
  assert.deepEqual(observed, planned);
  assert.deepEqual(loaded.cases, original);
});

test("the real expected-only projection refuses stale packs, altered predecessors and authority bytes", () => {
  const fixture = loaded.cases.find(
    (row) => row.pack === "art-variant-implicit-component-9854" && row.diagnostics.length,
  )!;
  const changed = structuredClone(fixture);
  changed.packReference.sha256 = "0".repeat(64);
  assert.throws(() => recordedDiagnosticSuccessors(changed));
  changed.packReference = fixture.packReference;
  changed.diagnostics[1].message += " altered";
  assert.throws(() => recordedDiagnosticSuccessors(changed));

  const ordinal = structuredClone(loaded.cases.find((row) => row.pack === "required-props-edges")!);
  ordinal.diagnostics[2].message = ordinal.diagnostics[2].message.replace(
    "_CheckProps_3",
    "_CheckProps_4",
  );
  assert.notDeepEqual(
    ordinal.diagnostics,
    loaded.cases.find((row) => row.pack === ordinal.pack)!.diagnostics,
  );
  assert.throws(
    () => recordedDiagnosticSuccessors(ordinal),
    "only the frozen expected ordinal predecessor may be read",
  );

  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-diagnostic-successor-"));
  try {
    for (const reference of records) {
      const target = path.join(temporary, reference.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(repo, reference.path), target);
    }
    assert.deepEqual(
      recordedDiagnosticSuccessors(fixture, temporary),
      recordedDiagnosticSuccessors(fixture),
    );
    fs.appendFileSync(path.join(temporary, records[0].path), " ");
    assert.throws(() => recordedDiagnosticSuccessors(fixture, temporary));
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

test("slot successor requires the exact predecessor code and source location", () => {
  const original = loaded.cases.find(
    (row) => row.case === "public-instance-exact-emit-and-constraint-controls",
  )!;
  const current = recordedDiagnosticSuccessors(original);
  assert.equal(current.diagnostics[4].code, 2769);
  assert.match(current.diagnostics[0].message, /property '\$emit'/u);
  for (const change of [{ code: 2769 }, { column: 30 }]) {
    const altered = structuredClone(original);
    Object.assign(altered.diagnostics[4], change);
    assert.throws(() => recordedDiagnosticSuccessors(altered));
  }
});
