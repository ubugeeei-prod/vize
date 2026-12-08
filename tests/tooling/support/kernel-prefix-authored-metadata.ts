import assert from "node:assert/strict";
import { join, posix } from "node:path";
import { resolveLogical } from "../../../tools/support/compat/github/canonical-corpus-logical-walk.ts";
import type {
  CorpusNodes,
  CorpusChildren,
  MetadataEntry,
} from "../../../tools/support/compat/github/canonical-corpus-types.ts";

// A separate authored syscall model. It is never derived by deleting failures
// from a real capture and supplies no native-kernel or corpus-acceptance credit.
export function authoredKernelMetadata(
  root: string,
  nodes: CorpusNodes,
  children: CorpusChildren,
  firstRejected: number,
): MetadataEntry[] {
  const rows: MetadataEntry[] = [];
  const visit = (logical: string, physical: string) => {
    const names = [...children.get(physical)!].sort((a, b) =>
      Buffer.compare(Buffer.from(a), Buffer.from(b)),
    );
    for (const name of names) {
      if (["node_modules", "_git-worktrees"].includes(name)) continue;
      const path = logical ? `${logical}/${name}` : name;
      const node = resolveLogical(nodes, path);
      const directory = ["40000", "160000"].includes(node.mode);
      if (node.followed >= firstRejected) {
        assert(directory, "Only authored directory prefixes exhaust this model");
        rows.push({
          path,
          followed: node.followed,
          error: {
            code: "ELOOP",
            errno: -40,
            syscall: "stat",
            path: join(root, path),
            message: `authored N=${firstRejected} directory prefix: ${path}`,
          },
        });
      } else {
        const row: MetadataEntry = { path, isDirectory: directory };
        if ((directory && nodes.has(path)) || (!directory && posix.extname(name) === ".vue"))
          row.followed = node.followed;
        rows.push(row);
        if (directory) visit(path, node.path);
      }
    }
  };
  visit("", "");
  return rows;
}
