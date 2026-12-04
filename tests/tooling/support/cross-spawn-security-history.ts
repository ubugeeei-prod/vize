import assert from "node:assert/strict";
import { createHash } from "node:crypto";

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
  const binding = Object.hasOwn(hashes, file) ? hashes[file] : undefined;
  if (!binding || hash(current) !== binding.current) return current;
  const previous = reverseCrossSpawnSecurityLeaves(file, current);
  assert.equal(hash(previous), binding.previous, `${file}: complete original dependency owner`);
  return previous;
}
