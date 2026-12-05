// Preserve #3936's original corpus and the prior Vue-import successor. The
// independent source-built capture removes exactly 14 owned ambient helpers.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { sha256 } from "./sha256.ts";
import { decodeFrames } from "./lsp-wire.ts";

const id = "lsp/fix-history/member-completion-without-vue-extras-3936";
const directory = "tests/_fixtures/differential/lsp-history/completion-origin-successor-14471";
const hashes: Record<string, string> = {
  "before.json": "ed80bf3070397486c1430c2e7353c1e47b345766fd0d1b688de7445c5e27f96f",
  "after.json": "35e9cbf5e111b215d0c1e0fdfc95866d7c4b82d0b12fd1beadefb8913adcc887",
  "source-identity.json": "434899194adb50c98acb7c2c7ebf68f897ceef9f5e00d46271abbc3e47444839",
  "owned-globals.json": "49eb04c2c62e9113abc2fbf4d16de45ada2ee451992b32cc23b872e39c69e302",
  "before-wire.bin.gz": "5fd794b2f8bf9f2fc337aa58106a2b8e73e4d9988aa745f46bd16251aad1399e",
  "after-wire.bin.gz": "a455467171c2f30ae26df6ddcc5b795d936c68d5fb48b6d9d1200765d234dd6a",
};

export function verifyCompletionOriginEvidence(
  before: unknown,
  after: unknown,
  previous: unknown,
  identity: ReturnType<typeof JSON.parse>,
  catalog: ReturnType<typeof JSON.parse>,
  beforeWire: Buffer,
  afterWire: Buffer,
): void {
  assert.equal(identity.source, "85d48c54d25ef5f3f018601b0ddb2b8189db3005");
  assert.equal(identity.driver, "7da19c4d0a8dba0540f32363fafc833577397aa1");
  assert.equal(identity.qualificationCredit, false);
  assert.equal(
    identity.provider.sha256,
    "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4",
  );
  assert.equal(identity.provider.version, "Version 7.0.2");
  assert.equal(
    identity.sourceFiles[
      "tests/_fixtures/differential/lsp-history/member-completion-without-vue-extras-3936/case.json"
    ],
    "4d29a23de0fb341354c08740401badc46b09fef1dc069ac885f172b71aeb20ae",
  );
  assert.equal(
    identity.sourceFiles["tests/differential/lsp-history-values.ts"],
    "4881dcfdfdcedef42a2da1aa66f1e569ea4c374fa41482ebee2d94d477af9224",
  );
  assert.equal(
    identity.sourceFiles["tests/differential/lsp-wire.ts"],
    "88934c62469259e8acac42ce188a4b1fdb4903cf0321e45f769dbd22493d5bd5",
  );
  assert.deepEqual(
    identity.binaries.map((binary: { source: string; sha256: string }) => [
      binary.source,
      binary.sha256,
    ]),
    [
      [
        "fb965d71fde04717170fd936b9abd8e60869ce7b",
        "bb0e89d41f4f37315cbd61648bfc20f32d601cc9fff07cf0b9d073a9f4328922",
      ],
      [
        "85d48c54d25ef5f3f018601b0ddb2b8189db3005",
        "dc4bdf8c94f470e9c2fdf362e159264c0a3fd8efee8b9a77629a0e05f873983d",
      ],
    ],
  );
  for (const binary of identity.binaries) {
    assert.equal(binary.receipt.sourceRevision, binary.source);
    assert.equal(binary.receipt.binarySha256, binary.sha256);
  }
  assert.equal(catalog.source, identity.source);
  assert.equal(
    sha256(Buffer.from(`${JSON.stringify(catalog, null, 2)}\n`)),
    hashes["owned-globals.json"],
  );
  assert.equal(catalog.parserVersion, "6.0.3");
  assert.equal(catalog.names.length, 14);
  assert.equal(catalog.assets.length, 4);
  for (const asset of catalog.assets)
    assert.equal(sha256(Buffer.from(asset.bytesBase64, "base64")), asset.sha256);
  assert.equal(
    sha256(beforeWire),
    "4bb517dba12cad3ad7c8a32023f3b2c42720899be4a197e0702cb417d2c51a45",
  );
  assert.equal(
    sha256(afterWire),
    "6b0d7ad56f5228c61250ac86bbdcd5c9883879d18c1285f141d3db85389e5598",
  );
  const lists = (wire: Buffer) =>
    decodeFrames(wire)
      .messages.filter(
        (message) =>
          Array.isArray(message.result) &&
          message.result.some((item: { label?: string }) => typeof item?.label === "string"),
      )
      .map((message) => message.result as { label: string }[]);
  const oldLists = lists(beforeWire),
    newLists = lists(afterWire);
  assert.equal(oldLists.length, 8);
  assert.equal(newLists.length, 8);
  for (let index = 0; index < 8; index += 2) {
    assert.deepEqual(oldLists[index], oldLists[index + 1], "two stable before observations");
    assert.deepEqual(newLists[index], newLists[index + 1], "two stable after observations");
  }
  const oldGlobal = oldLists[6],
    newGlobal = newLists[6];
  assert.equal(oldGlobal.length, 1088);
  assert.equal(newGlobal.length, 1074);
  assert.deepEqual(
    oldGlobal
      .filter((item) => catalog.names.includes(item.label))
      .map((item) => item.label)
      .sort(),
    catalog.names,
  );
  assert.deepEqual(
    oldGlobal.filter((item) => !catalog.names.includes(item.label)).map((item) => item.label),
    newGlobal.map((item) => item.label),
  );
  assert.deepEqual(before, previous, "the independent old executable passed the prior successor");
  const restored = structuredClone(after) as { result: { count: number } }[];
  assert.equal(restored[3].result.count, 1074);
  restored[3].result.count = 1088;
  assert.deepEqual(restored, before, "only the one recorded helper count may change");
}

export function withCompletionOriginSuccessor(
  root: string,
  caseId: string,
  originalBytes: Buffer,
  previous: unknown,
): unknown {
  if (caseId !== id) return previous;
  assert.equal(
    sha256(originalBytes),
    "69331942ad1777e96a8415337ba9bfa6df251ff090866a5b32fb4d2162f40d0f",
  );
  const read = (name: string) => {
    const bytes = fs.readFileSync(path.join(root, directory, name));
    assert.equal(sha256(bytes), hashes[name]);
    return bytes;
  };
  const json = (name: string) => JSON.parse(read(name).toString("utf8"));
  const before = json("before.json"),
    after = json("after.json");
  verifyCompletionOriginEvidence(
    before,
    after,
    previous,
    json("source-identity.json"),
    json("owned-globals.json"),
    gunzipSync(read("before-wire.bin.gz"), { maxOutputLength: 16 * 1024 * 1024 }),
    gunzipSync(read("after-wire.bin.gz"), { maxOutputLength: 16 * 1024 * 1024 }),
  );
  return after;
}
