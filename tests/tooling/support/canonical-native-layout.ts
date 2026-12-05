import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import type {
  CorpusNodes,
  VueFile,
} from "../../../tools/support/compat/github/canonical-corpus-types.ts";

// Independent authored layout: one finite copy alias and one owned ancestor
// edge. No physical metadata outcome supplies or removes an expected tuple.
export function expectedNativeFiles(
  root: string,
  nodes: CorpusNodes,
  firstRejected: number,
): VueFile[] {
  const sources = [...nodes.values()].filter(
    (node) => node.path.startsWith("jellyfin-vue/src/") && posix.extname(node.path) === ".vue",
  );
  sources.sort((left, right) => Buffer.compare(Buffer.from(left.path), Buffer.from(right.path)));
  const files: VueFile[] = [];
  const source = (directory: string) => {
    for (const node of sources) {
      const bytes = readFileSync(join(root, node.path));
      assert(node.id);
      assert.equal(
        createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
        node.id,
      );
      files.push([
        `${directory}/${posix.basename(node.path)}`,
        createHash("sha256").update(bytes).digest("hex"),
        bytes.length,
        node.id,
      ]);
    }
  };
  const visit = (directory: string, depth: number) => {
    if (depth + 1 < firstRejected) source(`${directory}/copy`);
    if (depth + 1 < firstRejected) visit(`${directory}/packaging/deb/root`, depth + 1);
    source(`${directory}/src`);
  };
  visit("jellyfin-vue", 0);
  return files;
}
