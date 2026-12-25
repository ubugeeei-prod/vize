import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const digests = {
  "compiler-macros": "858ea88f51f10e5aa7fbee4fdac74a4327ccab9da6f33fe2e38eb17aa2a0d071",
  "style-preprocessors": "6f62cc6f94955662711c9c0bc55004d6127c9be1b382131d387f27d5648a485e",
  "typecheck-errors": "65df29e1023380835fbb7720f0a0330161f2eb7a273261cfdcf9285e95c53353",
};
/** The import every generated module now names the shared helper types through. */
const sharedNamespaceImport = "import type * as __vize_shared from 'vize:virtual-ts';\\n";

/**
 * Generated modules import the shared helper types once instead of naming each
 * one through its own `import("...")` type. Undoing exactly that spelling must
 * reproduce every byte of the authenticated previous snapshot.
 */
export function readSharedNamespaceSnapshotSuccessor<T extends Record<string, unknown>>(
  root: string,
  id: keyof typeof digests,
  previous: { snapshotName: string; receipt: T },
): { snapshotName: string; receipt: T } {
  const snapshotName = id + "-current-shared-namespace-check";
  const read = (name: string) =>
    readFileSync(path.join(root, "tests/snapshots/check/__snapshots__", name + ".snap"), "utf8");
  const current = read(snapshotName);
  const snapshotSha256 = createHash("sha256").update(current).digest("hex");
  assert.equal(snapshotSha256, digests[id]);
  assert.equal(
    current
      .replaceAll(sharedNamespaceImport, "")
      .replaceAll("__vize_shared.", 'import(\\"vize:virtual-ts\\").'),
    read(previous.snapshotName),
  );
  return { snapshotName, receipt: { ...previous.receipt, snapshotSha256 } };
}
