import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { captureProjectCommand } from "./project-command-capture.mjs";

// The immutable reference predates the npm/linter/ directory migration.
export const referenceDirectory = "npm/oxlint/";

export type ReferenceTreeEntry = {
  filename: string;
  mode: string;
  blob: string;
  sha256: string;
  bytes: number;
};

export async function materializeReferenceTree(
  repository: string,
  root: string,
  revision: string,
): Promise<ReferenceTreeEntry[]> {
  const listing = await captureProjectCommand(
    "git",
    ["ls-tree", "-rz", revision, "--", referenceDirectory],
    { cwd: repository, encoding: "utf8", timeout: 120_000, maxBuffer: 32 * 1024 * 1024 },
  );
  assert.equal(listing.error, undefined);
  assert.equal(listing.signal, null);
  assert.equal(listing.status, 0, listing.stderr);
  const names = listing.stdout.split("\0").filter(Boolean);
  assert.ok(names.length > 0, "the pinned reference package source must not be empty");
  const entries: ReferenceTreeEntry[] = [];
  for (const entry of names) {
    const [metadata, filename] = entry.split("\t");
    const [mode, kind, blob] = metadata.split(" ");
    assert.equal(kind, "blob");
    assert.ok(["100644", "100755"].includes(mode));
    assert.ok(filename.startsWith(referenceDirectory) && !filename.split("/").includes(".."));
    const physical = path.join(root, filename.slice(referenceDirectory.length));
    fs.mkdirSync(path.dirname(physical), { recursive: true });
    const bytes = await captureProjectCommand("git", ["cat-file", "blob", blob], {
      cwd: repository,
      maxBuffer: 32 * 1024 * 1024,
    });
    assert.equal(bytes.error, undefined);
    assert.equal(bytes.signal, null);
    assert.equal(bytes.status, 0);
    fs.writeFileSync(physical, bytes.stdout, {
      flag: "wx",
      mode: mode === "100755" ? 0o755 : 0o644,
    });
    assert.ok(fs.readFileSync(physical).equals(bytes.stdout));
    entries.push({
      filename,
      mode,
      blob,
      sha256: createHash("sha256").update(bytes.stdout).digest("hex"),
      bytes: bytes.stdout.length,
    });
  }
  for (const required of ["package.json", "vite.config.ts", "src/index.ts", "src/cli.ts"])
    assert.ok(
      entries.some(({ filename }) => filename === referenceDirectory + required),
      `the pinned reference package must include ${required}`,
    );
  return entries;
}
