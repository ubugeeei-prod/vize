import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { identifyFile } from "./invariants.ts";
import { SPEC } from "./design.ts";

export const ARTIFACT_PATHS = [
  "evidence/",
  "!evidence/**/node_modules/**",
  `!evidence/native-source-image/${SPEC.native.binaryName}`,
] as const;
export function selectedFiles(
  root: string,
): readonly { path: string; bytes: number; sha256: string }[] {
  const files: { path: string; bytes: number; sha256: string }[] = [];
  function visit(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const filename = path.join(directory, entry.name);
      const relative = path.relative(root, filename).split(path.sep).join("/");
      if (
        relative === `native-source-image/${SPEC.native.binaryName}` ||
        relative === "selection-manifest.json"
      )
        continue;
      if (entry.isDirectory()) visit(filename);
      else {
        assert.ok(
          entry.isFile(),
          "retained artifacts must be regular files inside the evidence tree",
        );
        const identity = identifyFile(filename);
        files.push({ path: relative, bytes: identity.bytes, sha256: identity.sha256 });
      }
    }
  }
  visit(root);
  return files.sort((a, b) => a.path.localeCompare(b.path, "en"));
}
export function inventory(out: string): void {
  mkdirSync(out, { recursive: true });
  const files = selectedFiles(out);
  const manifest = {
    schema: "vize.oxlint.resource-artifact-selection.v1",
    driver: process.env.DRIVER_SHA ?? null,
    run: process.env.GITHUB_RUN_ID ?? null,
    attempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
    uploadPaths: ARTIFACT_PATHS,
    exclusions: [
      "installed node_modules trees",
      "duplicate extracted native .node; original authenticated ZIP retained",
    ],
    providerRetention:
      "metadata-only: exact locks and complete installed file/link byte/hash inventories; installed provider file bytes are not archived",
    nodeRuntimeRetention:
      "existing CI runtime trust plus executable byte/hash identity; Node binary is not archived",
    manifestSelfHash: "not recursively listed; artifact transport digest binds this manifest",
    sourceReleaseCredit: false,
    files,
    selectedBytes: files.reduce((sum, file) => sum + file.bytes, 0),
  };
  writeFileSync(
    path.join(out, "selection-manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      artifactSelectedFiles: files.length,
      selectedBytes: manifest.selectedBytes,
      providerBytesArchived: false,
    }),
  );
}
