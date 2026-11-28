import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SPEC } from "./design.ts";
import { identifyFile, sha256 } from "./invariants.ts";

const repository = "ubugeeei-prod/vize";
function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
async function api(route: string): Promise<unknown> {
  const token = process.env.GH_TOKEN;
  assert.ok(token, "read-only Actions token is required for artifact authority");
  const response = await fetch(`https://api.github.com/repos/${repository}/${route}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(60000),
  });
  assert.equal(response.status, 200, "GitHub authority request failed");
  return response.json();
}
function unzip(args: readonly string[], out: string): string {
  assert.ok(args[0] === "-Z1" || args[0] === "-t" || args[0] === "-q");
  const result = spawnSync("/usr/bin/unzip", args, { encoding: "utf8", timeout: 120000 });
  writeFileSync(
    join(out, `unzip-${args[0].slice(1)}.json`),
    JSON.stringify({ command: ["/usr/bin/unzip", ...args], ...result }, null, 2) + "\n",
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, "authenticated archive extraction failed");
  return result.stdout;
}
export async function authenticateNative(out: string): Promise<{ image: string; receipt: string }> {
  assert.equal(process.platform, SPEC.platform);
  assert.equal(process.arch, SPEC.arch);
  const run = record(await api(`actions/runs/${SPEC.native.producerRun}`));
  writeFileSync(join(out, "producer-run.json"), JSON.stringify(run, null, 2) + "\n");
  assert.equal(String(run.id), SPEC.native.producerRun);
  assert.equal(run.head_sha, SPEC.native.source);
  assert.equal(run.run_attempt, SPEC.native.producerAttempt);
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "success");
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.path, ".github/workflows/06-native-smoke.yml");
  assert.equal(record(run.repository).full_name, repository);
  const jobs = record(
    await api(`actions/runs/${SPEC.native.producerRun}/attempts/1/jobs?per_page=100`),
  );
  writeFileSync(join(out, "producer-jobs.json"), JSON.stringify(jobs, null, 2) + "\n");
  assert.ok(Array.isArray(jobs.jobs));
  const job = jobs.jobs.map(record).find((entry) => String(entry.id) === SPEC.native.producerJob);
  assert.ok(job, "the successful exact producer job is absent");
  assert.equal(job.conclusion, "success");
  assert.equal(String(job.run_id), SPEC.native.producerRun);
  assert.ok(Array.isArray(job.labels) && job.labels.includes(SPEC.runnerClass));
  const artifact = record(await api(`actions/artifacts/${SPEC.native.artifactId}`));
  writeFileSync(join(out, "artifact-metadata.json"), JSON.stringify(artifact, null, 2) + "\n");
  assert.equal(String(artifact.id), SPEC.native.artifactId);
  assert.equal(artifact.name, SPEC.native.artifactName);
  assert.equal(artifact.digest, SPEC.native.artifactDigest);
  assert.equal(artifact.expired, false);
  assert.equal(record(artifact.workflow_run).head_sha, SPEC.native.source);
  assert.equal(String(record(artifact.workflow_run).id), SPEC.native.producerRun);
  const token = process.env.GH_TOKEN;
  assert.ok(token);
  const redirect = await fetch(
    `https://api.github.com/repos/${repository}/actions/artifacts/${SPEC.native.artifactId}/zip`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(60000),
    },
  );
  assert.equal(redirect.status, 302);
  const location = redirect.headers.get("location");
  assert.ok(location && new URL(location).protocol === "https:");
  // The signed storage URL is never retained, and the GitHub token is not sent to storage.
  const download = await fetch(location, { signal: AbortSignal.timeout(180000) });
  assert.equal(download.status, 200);
  const bytes = new Uint8Array(await download.arrayBuffer());
  assert.equal(
    `sha256:${sha256(bytes)}`,
    SPEC.native.artifactDigest,
    "actual ZIP digest differs from reviewed artifact",
  );
  assert.equal(bytes.length, artifact.size_in_bytes);
  const archive = join(out, "native-source-image.zip");
  writeFileSync(archive, bytes);
  const entries = unzip(["-Z1", archive], out).trim().split("\n");
  for (const entry of entries)
    assert.ok(!entry.startsWith("/") && !entry.split("/").includes(".."), "unsafe archive member");
  unzip(["-t", archive], out);
  const directory = join(out, "native-source-image");
  mkdirSync(directory);
  unzip(["-q", archive, "-d", directory], out);
  const image = join(directory, SPEC.native.binaryName);
  const identity = identifyFile(image);
  assert.equal(identity.bytes, SPEC.native.binaryBytes);
  assert.equal(identity.sha256, SPEC.native.binarySha256);
  const receipt = join(directory, ".artifacts/native/build-token-receipt.json");
  const value = record(JSON.parse(readFileSync(receipt, "utf8")) as unknown);
  assert.equal(value.schema, "vize.native-image-build-token.v1");
  assert.equal(value.source, SPEC.native.source);
  assert.equal(value.runId, SPEC.native.producerRun);
  assert.equal(value.runAttempt, String(SPEC.native.producerAttempt));
  assert.equal(value.platform, SPEC.platform);
  assert.equal(value.arch, SPEC.arch);
  assert.equal(record(value.identity).kind, "native");
  assert.equal(record(value.identity).token, SPEC.native.token);
  assert.equal(record(value.binary).filename, SPEC.native.binaryName);
  assert.equal(record(value.binary).bytes, SPEC.native.binaryBytes);
  assert.equal(record(value.binary).sha256, SPEC.native.binarySha256);
  return { image, receipt };
}
