import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/native-smoke-release-payloads.json",
    import.meta.url,
  ),
);
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
assert.equal(sha256(raw), "076a35a74b703185ebc71866269a4e4b189ff6be9a260ec31407029270c9c93a");
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  qualificationCredit: boolean;
  beforeWorkflowSha256: string;
  afterWorkflowSha256: string;
  files: { path: string; before: string; afterSha256: string }[];
  beforeJob: string;
  afterJob: string;
  beforeHostJob: string;
  afterHostJob: string;
  beforeMuslJob: string;
  afterMuslJob: string;
};
assert.equal(record.schema, "vize.nativeSmokeReleasePayloads.v1");
assert.equal(record.qualificationCredit, false);

/** Restore all reviewed native smoke jobs before the frozen workflow gates. */
export function beforeNativeSmokeReleasePayloads(source: string): string {
  // Earlier archives remain subject to their own complete byte contracts.
  if (!source.includes("Build the Windows content-mapper entry")) return source;
  if (sha256(source) === record.beforeWorkflowSha256) return source;
  assert.equal(sha256(source), record.afterWorkflowSha256, "unreviewed native smoke workflow");
  assert.equal(source.split(record.afterJob).length, 2, "one complete fresh-install job");
  assert.equal(source.split(record.afterMuslJob).length, 2, "one complete musl fresh-install job");
  assert.equal(source.split(record.afterHostJob).length, 2, "one complete native host job");
  const predecessor = source
    .replace(record.afterJob, () => record.beforeJob)
    .replace(record.afterMuslJob, () => record.beforeMuslJob)
    .replace(record.afterHostJob, () => record.beforeHostJob);
  assert.equal(sha256(predecessor), record.beforeWorkflowSha256);
  return predecessor;
}

/** Restore an exact named file before older workflow/program closure custody. */
export function beforeNativeSmokeReleaseFile(file: string, source: Buffer): Buffer {
  const entry = record.files.find((entry) => entry.path === file);
  return entry && sha256(source) === entry.afterSha256 ? Buffer.from(entry.before) : source;
}
