import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  beforeForgePrivateKeySecurity,
  reverseForgePrivateKeySecurityLeaves,
  beforeCrossSpawnSecurity,
} from "./support/cross-spawn-security-history.ts";
const root = new URL("../../", import.meta.url);
for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml"]) {
  test(`Forge security successor preserves every historical byte of ${file}`, () => {
    const current = readFileSync(new URL(file, root));
    const previous = beforeForgePrivateKeySecurity(file, current);
    assert.notDeepEqual(previous, current);
    assert.deepEqual(
      beforeCrossSpawnSecurity(file, current),
      beforeCrossSpawnSecurity(file, previous),
    );
    assert.equal(beforeForgePrivateKeySecurity(file, previous), previous);
    assert.equal(beforeForgePrivateKeySecurity("foreign", current), current);
    const changed = Buffer.from(current);
    changed[0] = changed[0]! ^ 1;
    for (const unknown of [
      changed,
      Buffer.concat([current, Buffer.from("\n")]),
      Buffer.from([0xff]),
    ])
      assert.equal(beforeForgePrivateKeySecurity(file, unknown), unknown);
    const leaves =
      file === "pnpm-lock.yaml"
        ? [
            "  node-forge: 1.4.4\n",
            "  node-forge@1.4.4:",
            "sha512-T6VRRpF3+czIGcXW/LOeoD7Ej28d8CF1UMEAbJyJRUtYMvyXAgxUPW2kbUibumvV9LiUQAznJOFyeYclzSJMMg==",
          ]
        : ['  node-forge: "1.4.4"\n'];
    for (const leaf of leaves) {
      for (const replacement of ["", leaf + leaf]) {
        const invalid = Buffer.from(current.toString().replace(leaf, replacement));
        assert.throws(() => reverseForgePrivateKeySecurityLeaves(file, invalid));
        assert.equal(beforeForgePrivateKeySecurity(file, invalid), invalid);
      }
    }
    const extra = Buffer.concat([current, Buffer.from("\n")]);
    assert.ok(reverseForgePrivateKeySecurityLeaves(file, extra));
    assert.equal(beforeForgePrivateKeySecurity(file, extra), extra);
  });
}
