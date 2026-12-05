import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import path from "node:path";
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function fileBytes(file) {
  assert(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
  assert.equal(realpathSync(file), file);
  return readFileSync(file);
}
export function bytesAt(root, relative) {
  assert.equal(realpathSync(root), root);
  assert.equal(path.posix.normalize(relative), relative);
  assert(
    !path.posix.isAbsolute(relative) &&
      relative.split("/").every((part) => part && part !== "." && part !== ".."),
  );
  return fileBytes(path.join(root, relative));
}
export function receipt(file) {
  assert(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
  assert.equal(realpathSync(file), file);
  const fd = openSync(file, "r"),
    buffer = Buffer.alloc(1024 * 1024),
    digest = createHash("sha256");
  let bytes = 0;
  try {
    for (;;) {
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      digest.update(buffer.subarray(0, count));
      bytes += count;
    }
  } finally {
    closeSync(fd);
  }
  return { file, bytes, sha256: digest.digest("hex") };
}
export function census(root) {
  assert.equal(realpathSync(root), root);
  const rows = [];
  function walk(relative) {
    for (const name of readdirSync(path.join(root, relative)).sort()) {
      const file = path.posix.join(relative, name),
        full = path.join(root, file),
        stat = lstatSync(full);
      assert(!stat.isSymbolicLink());
      if (stat.isDirectory()) walk(file);
      else {
        assert(stat.isFile());
        rows.push({ ...receipt(full), file });
      }
    }
  }
  walk("");
  return rows;
}
