/** Profile-specific receipts prevent accidental cross-profile substitution. */
import assert from "node:assert/strict";
import { object, strings } from "./protocol.ts";
import type { Profile } from "./protocol.ts";
export function validateProfileReceipt(receipt: Record<string, unknown>, profile: Profile): void {
  assert.equal(receipt.profile, profile);
  const command = strings(receipt.command);
  assert.equal(command[0], "cargo");
  const flag = (name: string, value: string) => {
    const index = command.indexOf(name);
    assert.ok(index >= 0);
    assert.equal(command[index + 1], value);
  };
  if (profile === "release") {
    assert.equal(command[1], "zigbuild");
    assert.ok(command.includes("--release"));
    flag("--target", "x86_64-unknown-linux-gnu.2.17");
    assert.ok(command.includes('profile.release.lto="fat"'));
    assert.ok(command.includes("profile.release.codegen-units=1"));
    assert.ok(typeof receipt.zig === "string" && receipt.zig.length);
    assert.ok(typeof receipt.cargoZigbuild === "string" && receipt.cargoZigbuild.length);
    const glibc = object(receipt.glibcVerification);
    assert.equal(glibc.status, 0);
    assert.equal(typeof glibc.stdout, "string");
    const verifier = strings(glibc.command);
    assert.equal(verifier[0], "node");
    assert.equal(verifier[1], "tools/ci/commands/github/verify-glibc-symbols.ts");
    assert.equal(verifier.length, 3);
    assert.match(String(glibc.verifierSha256), /^[0-9a-f]{64}$/u);
  } else {
    assert.equal(command[1], "build");
    flag("--profile", "ci-opt");
    assert.ok(command.includes('profile.ci-opt.lto="thin"'));
    assert.ok(command.includes("profile.ci-opt.codegen-units=16"));
    assert.equal(receipt.glibcVerification, null);
    assert.equal(receipt.zig, null);
    assert.equal(receipt.cargoZigbuild, null);
  }
}
