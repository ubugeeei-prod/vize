import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { workflowPredecessor } from "../../../.x/support/ci/workflow-program-history.ts";
import { recordedBytes } from "../../../.x/support/role-move-source.ts";
const root = fileURLToPath(new URL("../../../", import.meta.url));

/** Byte-for-byte predecessor used by historical inverse and release-identity contracts. */
export function archivedWorkflow(...parts: (string | URL)[]): string {
  if (parts.at(-1) === "utf8") parts.pop();
  const file =
    parts[0] instanceof URL ? fileURLToPath(parts[0]) : path.resolve(root, ...(parts as string[]));
  assert.equal(path.dirname(file), path.join(root, ".github/workflows"));
  const current = recordedBytes(`.github/workflows/${path.basename(file)}`, readFileSync(file));
  return workflowPredecessor(path.basename(file, ".yml"), current, (relative) =>
    readFileSync(path.join(root, relative)),
  ).toString("utf8");
}
