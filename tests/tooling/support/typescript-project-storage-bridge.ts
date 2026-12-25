import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { scanStorage } from "../davinci-storage-scan.ts";

export const projectStorageBridgePaths = [
  "shared/shared_lib/src/path.rs",
  "shared/shared_lib/src/typescript_project.rs",
  "shared/shared_lib/src/typescript_project/rebase.rs",
] as const;
const bytes = readFileSync(
  new URL("../../_fixtures/tooling/typescript-project-storage-bridge-11794.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(bytes).digest("hex"),
  "d37487723b005646527081bbfc5311355fcd936ec24d2e5aa76793585f08a186",
);
const record = JSON.parse(bytes.toString("utf8")) as {
  schema: string;
  files: {
    from: string;
    to: string;
    referenceBlob: string;
    currentBlob: string;
    transformation: string;
    referenceSource: string;
    issues: string[];
  }[];
};
assert.equal(record.schema, "vize.typescript-project-storage-bridge.v1");
assert.deepEqual(
  record.files.map((file) => file.to),
  projectStorageBridgePaths,
);
const blob = (source: string) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(source)}\0`)
    .update(source)
    .digest("hex");

// The ordered package reader adds one default host method and two module
// declarations. Pin the full successor, then recover the exact moved source
// for the original Carton comparison. Audit storage on the live body below.
function movedSource(file: string, current: string): string {
  if (file !== "shared/shared_lib/src/typescript_project.rs") return current;
  assert.equal(blob(current), "10a8d4dccef73588e6a3abd3d13d9ca349847eee");
  return current
    .replace("mod package;\n", "")
    .replace(
      "pub use package::{ConfigPackage, Selection as ExportSelection, Target as ExportTarget};\n",
      "",
    )
    .replace(
      `    /// Override on byte-backed hosts to preserve package condition order.
    /// Value-only hosts keep using their observed reader.
    fn read_extends_package(&self, path: &Path) -> Option<ConfigPackage> {
        serde_json::from_value(self.read_jsonc_observed(path).ok()?).ok()
    }
`,
      "",
    );
}

/** Account for the same Carton std bridges only after authenticating every moved body. */
export function movedProjectStorageIssues(sources: Record<string, string | null>): string[] {
  assert.deepEqual(Object.keys(sources).sort(), [...projectStorageBridgePaths].sort());
  // With no moved files the original stage policy remains exactly unchanged.
  if (Object.values(sources).every((source) => source === null)) return [];
  return record.files.flatMap((file) => {
    const current = sources[file.to];
    assert.ok(typeof current === "string", "incomplete project loader storage move");
    const moved = movedSource(file.to, current);
    assert.equal(blob(moved), file.currentBlob, `complete moved storage source: ${file.to}`);
    const restored =
      file.transformation === "counter-crate-qualifier"
        ? moved.replaceAll("crate::micro_count!", "vize_l0::micro_count!")
        : file.transformation === "retain-carton-tests"
          ? `${moved}\n#[cfg(test)]\nmod tests;\n`
          : moved;
    assert.equal(restored, file.referenceSource, `complete original Carton source: ${file.from}`);
    assert.equal(blob(restored), file.referenceBlob);
    const originalIssues = scanStorage(restored).issues;
    assert.deepEqual(scanStorage(current).issues, originalIssues);
    assert.deepEqual(
      file.issues,
      originalIssues.map((issue) => `${file.to}: ${issue}`),
    );
    return file.issues;
  });
}
