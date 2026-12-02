/** Download only the explicitly selected, successful frozen correctness controller artifact. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { object, sha } from "./cache-campaign-schema.ts";

const runId = process.env.CORRECTNESS_RUN_ID,
  digest = process.env.CORRECTNESS_ARTIFACT_SHA256;
assert(runId && /^[1-9][0-9]*$/u.test(runId), "an exact correctness run is required");
assert(digest && /^[a-f0-9]{64}$/u.test(digest), "reviewed actual artifact ZIP SHA is required");
const root = resolve("../evidence/correctness-input");
assert(!existsSync(root));
mkdirSync(root, { recursive: true });
const supplier: unknown = JSON.parse(
  readFileSync(new URL("./correctness-supplier.json", import.meta.url), "utf8"),
);
object(supplier, "frozen correctness supplier");
function gh(args: string[]): Buffer {
  const result = spawnSync("gh", args, { maxBuffer: 1024 * 1024 * 1024 });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stderr.toString("utf8"));
  return result.stdout;
}
function api(path: string): Record<string, unknown> {
  const value: unknown = JSON.parse(gh(["api", path]).toString("utf8"));
  object(value, path);
  return value;
}
const run = api(`/repos/ubugeeei-prod/vize/actions/runs/${runId}`);
writeFileSync(join(root, "run.json"), JSON.stringify(run, null, 2) + "\n", { flag: "wx" });
assert.equal(String(run.id), runId);
assert.equal(run.head_sha, supplier.controller);
assert.equal(run.name, supplier.runName);
assert.equal(run.path, supplier.workflowPath);
assert.equal(run.status, "completed");
assert.equal(run.conclusion, "success");
assert.equal(run.event, "workflow_dispatch");
const collection = api(`/repos/ubugeeei-prod/vize/actions/runs/${runId}/artifacts?per_page=100`);
assert(Array.isArray(collection.artifacts));
const matches = collection.artifacts.filter((item: unknown) => {
  object(item, "artifact metadata");
  return item.name === supplier.artifactName;
});
assert.equal(matches.length, 1);
const artifact = matches[0];
object(artifact, "selected artifact");
assert.equal(artifact.expired, false);
assert.equal(artifact.digest, `sha256:${digest}`);
assert(Number.isSafeInteger(artifact.id) && Number(artifact.id) > 0);
writeFileSync(join(root, "artifact.json"), JSON.stringify(artifact, null, 2) + "\n", {
  flag: "wx",
});
const zip = gh(["api", `/repos/ubugeeei-prod/vize/actions/artifacts/${String(artifact.id)}/zip`]);
writeFileSync(join(root, "artifact.zip"), zip, { flag: "wx" });
assert.equal(sha(zip), digest, "actual downloaded archive differs from the reviewed digest");
writeFileSync(
  join(root, "selection.json"),
  JSON.stringify({ runId, artifactId: artifact.id, sha256: digest }, null, 2) + "\n",
  { flag: "wx" },
);
function command(executable: string, args: string[]): string {
  const result = spawnSync(executable, args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
const members = command("unzip", ["-Z1", join(root, "artifact.zip")])
  .trim()
  .split(/\r?\n/u);
assert.deepEqual(members.sort(), [
  "canon-key-correctness.tgz",
  "evidence/correctness-receipt.json",
]);
command("unzip", ["-q", join(root, "artifact.zip"), "-d", join(root, "download")]);
const tar = join(root, "download/canon-key-correctness.tgz");
const paths = command("tar", ["-tzf", tar]).trim().split(/\r?\n/u);
assert(paths.length > 0);
for (const path of paths)
  assert(
    /^(?:evidence|control-evidence)\//u.test(path) && !path.split("/").includes(".."),
    "unowned tar path",
  );
for (const line of command("tar", ["-tvzf", tar]).trim().split(/\r?\n/u))
  assert(/^[d-]/u.test(line), "correctness archive cannot contain links or special files");
mkdirSync(join(root, "unpacked"));
command("tar", [
  "-xzf",
  tar,
  "-C",
  join(root, "unpacked"),
  "--no-same-owner",
  "--no-same-permissions",
]);
