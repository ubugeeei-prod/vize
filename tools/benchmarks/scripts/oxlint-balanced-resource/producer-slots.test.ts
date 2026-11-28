import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { sha256 } from "./invariants.ts";
import { GENERATED_SLOTS, verifyProducerSlot } from "./producer-slots.ts";

test("only the exact two generated slots accept their separately pinned Git/artifact/diff authorities", () => {
  const helper = path.dirname(fileURLToPath(import.meta.url));
  assert.deepEqual([...GENERATED_SLOTS.keys()], ["npm/native/index.js", "npm/native/index.d.ts"]);
  const changed = (hash: string) => (hash[0] === "0" ? "1" : "0") + hash.slice(1);
  for (const [file, slot] of GENERATED_SLOTS) {
    const diff = {
      sha256: sha256(
        readFileSync(path.join(helper, "native-generated", path.basename(file) + ".diff")),
      ),
    };
    const git = { sha256: slot.git },
      artifact = { sha256: slot.artifact };
    assert.equal(
      verifyProducerSlot(file, git, slot.artifact, artifact, diff).artifactSha256,
      slot.artifact,
    );
    assert.throws(() =>
      verifyProducerSlot(file, { sha256: changed(slot.git) }, slot.artifact, artifact, diff),
    );
    assert.throws(() => verifyProducerSlot(file, git, changed(slot.artifact), artifact, diff));
    assert.throws(() =>
      verifyProducerSlot(file, git, slot.artifact, { sha256: changed(slot.artifact) }, diff),
    );
    assert.throws(() =>
      verifyProducerSlot(file, git, slot.artifact, artifact, { sha256: changed(slot.diff) }),
    );
    assert.throws(() => verifyProducerSlot(file, git, slot.artifact));
    assert.throws(() => verifyProducerSlot(file + ".other", git, slot.artifact, artifact, diff));
  }
});
test("all other receipt sources remain exact Git checks with no mismatch fallback", () => {
  const git = { sha256: "a".repeat(64) };
  assert.equal(
    verifyProducerSlot("crates/vize_vitrine/build.rs", git, git.sha256).authority,
    "immutable675 Git source",
  );
  assert.throws(() => verifyProducerSlot("crates/vize_vitrine/build.rs", git, "b".repeat(64)));
  assert.throws(() =>
    verifyProducerSlot("npm/native/native-binding.js", git, "b".repeat(64), {
      sha256: "b".repeat(64),
    }),
  );
  assert.throws(() => verifyProducerSlot("toString", git, "b".repeat(64)));
});
