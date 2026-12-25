import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sha256 } from "../differential/manifest.mjs";
import { loadFormatterApiManifest } from "../differential/formatter-api.mjs";
import {
  quotedWidgetAttributes,
  resolvePreservedDynamicAttributeSnapshot,
  validateDynamicAttributeSnapshots,
} from "../differential/formatter-dynamic-attribute-snapshot.ts";

type PathAsset = { path: string };
type SnapshotAuthority = Record<
  "originalSnapshot" | "historicalSource" | "currentSource" | "currentSnapshot" | "currentManifest",
  PathAsset
>;
type InputCase = { id: string; input: PathAsset };
type InputManifest = { cases: InputCase[] };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const directory = "tests/_fixtures/differential/formatter-history";
const snapshot =
  "formatter/formatter/tests/snapshots/history_template_dynamic_attribute_barriers.snap.txt";
const original = "8ac484028f3a4bb232181ba779333777aa2cadcf6d533c327d8186bb3cc99966";
const current = "d6868cfb14bfff2055bc7f7a46cbce7e6e37ed3de30953ca67ae396f59a36a10";

void test("original historical input and Git golden remain exact beside the extended current owner", () => {
  const snapshots = validateDynamicAttributeSnapshots(root);
  assert.equal(snapshots.original.length, 154);
  assert.equal(snapshots.current.length, 203);
  assert.equal(
    sha256(fs.readFileSync(path.join(root, directory, "prepared-manifest.json"))),
    "6040f2482ecb5fb212f90deb1ad49a4d60392faa5b1c065593f8f0fe2c16a6a9",
  );
  const prepared = loadFormatterApiManifest(
    path.join(root, directory, "prepared-manifest.json"),
    root,
  );
  assert.equal(prepared.cases.length, 82);
  const historical = prepared.cases.find(
    (row: { id: string }) => row.id === "prepared/template-dynamic-attribute-barriers",
  );
  assert(historical);
  assert(historical.input.equals(Buffer.from(snapshots.originalInput)));
  assert(historical.expected.equals(snapshots.original));
  const added = loadFormatterApiManifest(
    path.join(root, directory, "current-dynamic-attribute-owner-manifest.json"),
    root,
  );
  assert.equal(added.cases.length, 1);
  assert(added.cases[0].input.equals(Buffer.from(snapshots.currentInput)));
  assert(added.cases[0].expected.equals(snapshots.current));
  assert.notEqual(added.cases[0].id, historical.id);
});

void test("snapshot selection rejects unknown declared hashes and preserves ordinary unrelated sources", () => {
  assert.equal(
    resolvePreservedDynamicAttributeSnapshot(root, {
      path: "unrelated.txt",
      sha256: "0".repeat(64),
    }),
    null,
  );
  assert.equal(
    resolvePreservedDynamicAttributeSnapshot(root, { path: snapshot, sha256: current }),
    null,
  );
  const preserved = resolvePreservedDynamicAttributeSnapshot(root, {
    path: snapshot,
    sha256: original,
  });
  assert(preserved);
  assert.equal(sha256(preserved), original);
  assert.throws(
    () =>
      resolvePreservedDynamicAttributeSnapshot(root, { path: snapshot, sha256: "0".repeat(64) }),
    /unknown dynamic-attribute/,
  );
});

void test("restricted independent fixture lexer refuses missing or unaccounted source bytes", () => {
  assert.throws(() => quotedWidgetAttributes('<Widget :z="first()" garbage />'));
  assert.throws(() => quotedWidgetAttributes("<Widget :z=first() />"));
  assert.throws(() => quotedWidgetAttributes('<Widget :z="first()" /><Other />'));
});

void test("either preserved or live snapshot mutation is refused without a Git checkout", (t) => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "formatter-attribute-snapshots-"));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const authorityPath = `${directory}/dynamic-attribute-snapshot-authority.json`;
  const authority = JSON.parse(
    fs.readFileSync(path.join(root, authorityPath), "utf8"),
  ) as SnapshotAuthority;
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, directory, "prepared-manifest.json"), "utf8"),
  ) as InputManifest;
  const originalCase = manifest.cases.find(
    (row) => row.id === "prepared/template-dynamic-attribute-barriers",
  );
  assert(originalCase);
  const originalInput = originalCase.input.path;
  const added = JSON.parse(
    fs.readFileSync(path.join(root, authority.currentManifest.path), "utf8"),
  ) as InputManifest;
  for (const relative of [
    authorityPath,
    authority.originalSnapshot.path,
    authority.historicalSource.path,
    authority.currentSource.path,
    authority.currentSnapshot.path,
    authority.currentManifest.path,
    `${directory}/prepared-manifest.json`,
    originalInput,
    added.cases[0].input.path,
  ]) {
    const destination = path.join(scratch, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, relative), destination);
  }
  assert.doesNotThrow(() => validateDynamicAttributeSnapshots(scratch));
  for (const entry of [
    authority.originalSnapshot,
    authority.currentSnapshot,
    authority.historicalSource,
    authority.currentSource,
  ]) {
    const file = path.join(scratch, entry.path),
      bytes = fs.readFileSync(file);
    fs.writeFileSync(file, Buffer.concat([bytes, Buffer.from(" ")]));
    assert.throws(() => validateDynamicAttributeSnapshots(scratch), /snapshot authority changed/);
    fs.writeFileSync(file, bytes);
  }
});
