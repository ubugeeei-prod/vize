import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { retainNativeUse } from "../../npm/ui/scripts/source-quality/native-use-evidence.ts";

const use = { filename: "/src/雪.vue", source: "abc", returned: true };
const validToken = "0123456789abcdef0123456789abcdef";
test("native use retains actual token reads and separate disk candidates without loading them", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ui-native-use-"));
  const output = path.join(directory, "evidence");
  const image = path.join(directory, "vize-vitrine.fixture.node");
  fs.writeFileSync(image, "file bytes only, never loaded");
  let reads = 0;
  try {
    retainNativeUse(
      () => {
        reads++;
        return validToken;
      },
      use,
      output,
      () => [image],
    );
    retainNativeUse(
      () => {
        throw Error("a second receipt must not read the binding");
      },
      use,
      output,
    );
    const files = fs.readdirSync(output);
    assert.equal(files.length, 1);
    const packet = JSON.parse(fs.readFileSync(path.join(output, files[0]), "utf8"));
    assert.equal(reads, 2);
    assert.deepEqual(packet.binding, {
      usedToken: validToken,
      repeatedToken: validToken,
      equal: true,
      validToken: true,
    });
    assert.equal(
      packet.call.sourceSHA256,
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    assert.equal(
      packet.sharedObjectCandidates[0].sha256,
      createHash("sha256").update(fs.readFileSync(image)).digest("hex"),
    );
    assert.equal(packet.loadedImageSHA256, null);
    assert.equal(packet.corsaChildWaitStatus, null);
    assert.equal(packet.nativeQualification, false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("disabled or failed native-use observation cannot add calls or throw into lint", () => {
  let reads = 0;
  retainNativeUse(
    () => {
      reads++;
      return null;
    },
    use,
    "",
  );
  assert.equal(reads, 0);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ui-native-use-failure-"));
  try {
    const blocked = path.join(directory, "blocked");
    fs.writeFileSync(blocked, "keep");
    assert.doesNotThrow(() =>
      retainNativeUse(
        () => {
          throw Error("original token failure");
        },
        use,
        blocked,
      ),
    );
    assert.doesNotThrow(() =>
      retainNativeUse(
        () => null,
        use,
        blocked,
        () => [],
      ),
    );
    assert.equal(fs.readFileSync(blocked, "utf8"), "keep");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
