import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const hashes: Record<string, { current: string; previous: string }> = {
  "pnpm-lock.yaml": {
    current: "d53a15ef158744160800d893106f006081232a832beaa18cb79f02d09c43dfe0",
    previous: "90b83e6b5324aa048614ab3b4eb5eba6de5e91a5589e778f96c4d5ebd472e6cf",
  },
  "pnpm-workspace.yaml": {
    current: "11ee813dd06c7e16b0a0369d2b9fe6583b146610bb12892c244bca1b9d8115d0",
    previous: "e46a17b41faf7b2ee5c42f883e0bb77977365e6d7470c716bfb51faac32664ea",
  },
};
const hash = (body: Buffer) => createHash("sha256").update(body).digest("hex");

export function reverseCrossSpawnSecurityLeaves(file: string, current: Buffer): Buffer {
  current = beforeForgePrivateKeySecurity(file, current);
  assert.ok(Object.hasOwn(hashes, file), "only the two reviewed dependency owners");
  let body = current.toString("utf8");
  assert.ok(Buffer.from(body).equals(current), "dependency owner must be complete UTF-8");
  const edits: [string, string, number][] = [
    ["  cross-spawn@>=7.0.0 <7.1.1: 7.1.1\n", "  cross-spawn@>=7.0.0 <7.1.0: 7.1.0\n", 1],
  ];
  if (file === "pnpm-lock.yaml") {
    edits.push(
      ["  cross-spawn@7.1.1:\n", "  cross-spawn@7.1.0:\n", 2],
      ["      cross-spawn: 7.1.1\n", "      cross-spawn: 7.1.0\n", 6],
      [
        "sha512-5C1f5EJPk6MZcJQRmWrfv8T5Vo+9H/OIZTOJdrTAZlmQDeMdmZxMQD6IHJMkvmF253SajbDvJ8UHJy3xjj9tyA==",
        "sha512-/PHUIV1x/hZLpJN8KmyV2aYkT8pll4RjQ59TmhwkL/9B4HdOtlBQ2pos6iB2cfVRzpGHk3HXlRa8sdVYrPjIYw==",
        1,
      ],
    );
  }
  for (const [after, before, count] of edits) {
    assert.equal(body.split(after).length - 1, count, `${file}: exact security leaf count`);
    body = body.replaceAll(after, before);
  }
  return Buffer.from(body);
}

/** Unknown bodies retain their bytes and remain subject to every original assertion. */
export function beforeCrossSpawnSecurity(file: string, current: Buffer): Buffer {
  current = beforeForgePrivateKeySecurity(file, current);
  const binding = Object.hasOwn(hashes, file) ? hashes[file] : undefined;
  if (!binding || hash(current) !== binding.current) return current;
  const previous = reverseCrossSpawnSecurityLeaves(file, current);
  assert.equal(hash(previous), binding.previous, `${file}: complete original dependency owner`);
  return previous;
}

const forgeHashes: Record<string, string> = {
  "pnpm-lock.yaml": "fe1740be58a6a1905d462a6633ab7fec67a7f76defc7a40e4348fd0879f6b36b",
  "pnpm-workspace.yaml": "6ecbb26bd8806e89d0dc8e72586cbb1de04261978c0710ad9da9bb1dfd078cb6",
};

export function reverseForgePrivateKeySecurityLeaves(file: string, current: Buffer): Buffer {
  assert.ok(Object.hasOwn(forgeHashes, file), "only two Forge dependency owners");
  let body = current.toString("utf8");
  assert.ok(Buffer.from(body).equals(current), "complete UTF-8 dependency owner");
  const edits: [string, string, number][] =
    file === "pnpm-lock.yaml"
      ? [
          ["  node-forge: 1.4.4\n", "  node-forge: 1.4.3\n", 2],
          ["  node-forge@1.4.4:", "  node-forge@1.4.3:", 2],
          [
            "sha512-T6VRRpF3+czIGcXW/LOeoD7Ej28d8CF1UMEAbJyJRUtYMvyXAgxUPW2kbUibumvV9LiUQAznJOFyeYclzSJMMg==",
            "sha512-P6wzfh6t70avmV8FrVEAd/36sOPJQ+hkaJVX1Laap9J/77m7M0eyozDvc8SwnDf4P7MP94gwbAAo0rg3YVXT+g==",
            1,
          ],
        ]
      : [['  node-forge: "1.4.4"\n', '  node-forge: "1.4.3"\n', 1]];
  for (const [after, before, count] of edits) {
    assert.equal(body.split(after).length - 1, count, "exact Forge security leaf count");
    body = body.replaceAll(after, before);
  }
  return Buffer.from(body);
}

const root = new URL("../../../", import.meta.url);

/**
 * The bytes a dependency owner's history is anchored on. The lockfile and the
 * workspace manifest are frozen at the Forge security graph, so dependency
 * changes never rewrite this history; other owners are read live.
 */
export function dependencyOwner(file: string): Buffer {
  if (!Object.hasOwn(forgeHashes, file)) return readFileSync(new URL(file, root));
  const frozen = readFileSync(
    new URL(`tests/_fixtures/byte-custody/${file}.forge-private-key-security.txt`, root),
  );
  assert.equal(hash(frozen), forgeHashes[file], `${file}: frozen Forge security graph`);
  return frozen;
}

/** Only the exact Forge security graph may inherit the unchanged older history. */
export function beforeForgePrivateKeySecurity(file: string, current: Buffer): Buffer {
  if (!Object.hasOwn(forgeHashes, file) || hash(current) !== forgeHashes[file]) return current;
  const previous = reverseForgePrivateKeySecurityLeaves(file, current);
  assert.equal(hash(previous), hashes[file]!.current, "complete pre-Forge dependency owner");
  return previous;
}
