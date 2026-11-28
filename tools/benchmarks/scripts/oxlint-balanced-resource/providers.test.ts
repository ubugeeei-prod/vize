import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { installed, validateLock, validateProvider } from "./providers.ts";

test("provider authority captures symlink retargeting, membership and byte changes and rejects external targets", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-balanced-provider-"));
  try {
    const provider = path.join(root, "provider");
    mkdirSync(provider);
    writeFileSync(path.join(provider, "one"), "one");
    writeFileSync(path.join(provider, "two"), "two");
    symlinkSync("one", path.join(provider, "bin"));
    const expected = installed(provider);
    assert.deepEqual(installed(provider), expected);
    unlinkSync(path.join(provider, "bin"));
    symlinkSync("two", path.join(provider, "bin"));
    assert.notDeepEqual(installed(provider), expected);
    writeFileSync(path.join(provider, "two"), "changed");
    assert.notDeepEqual(installed(provider), expected);
    writeFileSync(path.join(provider, "new"), "membership changed");
    assert.notDeepEqual(installed(provider), expected);
    writeFileSync(path.join(root, "outside"), "external");
    unlinkSync(path.join(provider, "bin"));
    symlinkSync("../outside", path.join(provider, "bin"));
    assert.throws(() => installed(provider), /escapes/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("both locked providers are portable and local links, missing integrities and dependency substitution refuse", () => {
  const helper = path.dirname(fileURLToPath(import.meta.url));
  for (const name of ["build-provider", "host"]) validateProvider(path.join(helper, name));
  const manifest = { dependencies: { fixed: "1.0.0" } };
  const entry = {
    version: "1.0.0",
    resolved: "https://registry.npmjs.org/fixed/-/fixed-1.0.0.tgz",
    integrity: "sha512-YWJjZA==",
  };
  const makeLock = (changed: unknown) => ({
    lockfileVersion: 3,
    packages: { "": manifest, "node_modules/fixed": changed },
  });
  validateLock(manifest, makeLock(entry));
  for (const changed of [
    { ...entry, link: true },
    { ...entry, resolved: "file:../local" },
    { ...entry, integrity: undefined },
  ])
    assert.throws(() => validateLock(manifest, makeLock(changed)));
  assert.throws(() => validateLock({ dependencies: { fixed: "2.0.0" } }, makeLock(entry)));
});
