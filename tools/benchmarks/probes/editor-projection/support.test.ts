import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dependencyIdentity } from "./support.ts";

const rootLock = fileURLToPath(new URL("../../../../Cargo.lock", import.meta.url));
const probe =
  path.basename(path.dirname(fileURLToPath(import.meta.url))) === "editor-projection"
    ? "editor_projection_probe"
    : "fresco_signal_dispatch_probe";
const source = `version = 4
[[package]]
name = "registry-dependency"
version = "1.0.0"
source = "registry+https://github.com/rust-lang/crates.io-index"
checksum = "${"ab".repeat(32)}"
[[package]]
name = "workspace-dependency"
version = "0.0.0"
[[patch.unused]]
name = "unused-fork"
version = "9.0.0"
`;
const own = `[[package]]\nname = "${probe}"\nversion = "0.0.0"\n`;

function locks(t: { after(fn: () => void): void }, original: string, resolved: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-probe-lock-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const from = path.join(dir, "original.lock");
  const to = path.join(dir, "resolved.lock");
  fs.writeFileSync(from, original);
  fs.writeFileSync(to, resolved);
  return () => dependencyIdentity(from, to);
}

test("the actual source lock's unused patch is not a duplicate package field", () => {
  assert.ok(dependencyIdentity(rootLock, rootLock).packages > 0);
});

test("unused patches stay outside the resolved package identity set", (t) => {
  const resolved = source + own;
  assert.equal(locks(t, source, resolved)().packages, 3);
  const promoted = resolved + '[[package]]\nname = "unused-fork"\nversion = "9.0.0"\n';
  assert.throws(locks(t, source, promoted), /dependency identity changed/);
});

test("changed versions, sources and checksums still fail closed", (t) => {
  for (const [from, to] of [
    ['version = "1.0.0"', 'version = "2.0.0"'],
    ['source = "registry+', 'source = "changed+'],
    ["ab".repeat(32), "cd".repeat(32)],
  ]) {
    assert.throws(
      locks(t, source, source.replace(from!, to!) + own),
      /dependency (identity|checksum) changed/,
    );
  }
});

test("duplicate package fields and incomplete package records remain errors", (t) => {
  const duplicate = source.replace(
    'name = "workspace-dependency"',
    'name = "workspace-dependency"\nname = "other"',
  );
  assert.throws(locks(t, duplicate, source), /duplicate Cargo lock identity field/);
  assert.throws(
    locks(t, '[[package]]\nname = "orphan"\n', source),
    /missing Cargo lock package identity/,
  );
});
