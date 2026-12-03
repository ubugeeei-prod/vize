import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decode, object } from "./state.ts";
export interface ArtifactPolicy {
  key: string;
  run: number;
  job: number;
  artifact: number;
  name: string;
  bytes: number;
  sha256: string;
  controller: string;
  outcome: "success" | "failure";
  lane: "fx4" | "ref-value" | "kernel" | "ci-opt" | "release";
  ordinaryVA?: number;
  auxiliaryVA?: number;
}
export const repository = "ubugeeei-prod/vize",
  repositoryId = 1123610216,
  workflowId = 398335757;
export const policies: readonly ArtifactPolicy[] = [
  {
    key: "fx4-1eeb",
    run: 46995825354,
    job: 143874850791,
    artifact: 15668185685,
    name: "product-fx4-correctness-1eeb",
    bytes: 86959965,
    sha256: "22224ef0ec5f0c8ce7ebd859adf454d8cfb3d4d60e02de45bcc6c4357acce0b2",
    controller: "32d77e55197a01dfe0fd935ddaec6a4e4ef9919e",
    outcome: "success",
    lane: "fx4",
  },
  {
    key: "kernel-a52",
    run: 46995875014,
    job: 143875033520,
    artifact: 15667775861,
    name: "product-codegen-kernel-a52",
    bytes: 313901778,
    sha256: "8ae88c42b18f17323ad46ebee1af26668132f2bffab13ef2cd1c203977b28451",
    controller: "acd0d7e50c2c66fca00cf41f6a9e302321b08a16",
    outcome: "failure",
    lane: "kernel",
    ordinaryVA: 14176400,
    auxiliaryVA: 14176656,
  },
  {
    key: "ci-opt-a52",
    run: 46995875014,
    job: 143875033661,
    artifact: 15666198939,
    name: "product-codegen-ci-opt-a52",
    bytes: 390068531,
    sha256: "4ca8fe21c8617e315c50d273eefde36e122f441a782d9e6e5c9d38e9bd9f4cec",
    controller: "acd0d7e50c2c66fca00cf41f6a9e302321b08a16",
    outcome: "failure",
    lane: "ci-opt",
    ordinaryVA: 16174432,
    auxiliaryVA: 16175040,
  },
  {
    key: "release-a52",
    run: 46995875014,
    job: 143875033116,
    artifact: 15669015613,
    name: "product-codegen-release-a52",
    bytes: 349007488,
    sha256: "f6aa5782bbc74ef0724ffec9c7cd8778ef8a506822603f538a378507b0590b3a",
    controller: "acd0d7e50c2c66fca00cf41f6a9e302321b08a16",
    outcome: "failure",
    lane: "release",
    ordinaryVA: 11250224,
    auxiliaryVA: 11250864,
  },
  {
    key: "ref-value-e101",
    run: 47006522028,
    job: 143913035827,
    artifact: 15673611527,
    name: "product-fx4-correctness-e101",
    bytes: 86984937,
    sha256: "97b1780ae84d47f0171d3470e4976acb3e43111c760bdbbaa260cc1989192ef0",
    controller: "12d1bbc3166e314522775e3af721cc6906a65125",
    outcome: "success",
    lane: "ref-value",
  },
];
export function expectedBytes(name: "fx4" | "ref-value" | "codegen"): Buffer {
  return readFileSync(new URL(`./expected-${name}.json`, import.meta.url));
}
export function expected(name: "fx4" | "ref-value" | "codegen"): Record<string, unknown> {
  const v: unknown = JSON.parse(decode(expectedBytes(name)));
  object(v);
  return v;
}
export function metadata(
  policy: ArtifactPolicy,
  run: unknown,
  artifact: unknown,
  job: unknown,
): void {
  object(run);
  object(artifact);
  object(job);
  assert.equal(run.id, policy.run);
  assert.equal(run.workflow_id, workflowId);
  assert.equal(run.path, ".github/workflows/pr-performance-observation.yml");
  assert.equal(run.run_attempt, 1);
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, policy.outcome);
  assert.equal(run.head_sha, policy.controller);
  object(run.repository);
  assert.equal(run.repository.id, repositoryId);
  assert.equal(run.repository.full_name, repository);
  object(run.head_repository);
  assert.equal(run.head_repository.id, repositoryId);
  assert.equal(run.head_repository.full_name, repository);
  assert.equal(artifact.id, policy.artifact);
  assert.equal(artifact.name, policy.name);
  assert.equal(artifact.size_in_bytes, policy.bytes);
  assert.equal(artifact.digest, `sha256:${policy.sha256}`);
  assert.equal(artifact.expired, false);
  object(artifact.workflow_run);
  assert.equal(artifact.workflow_run.id, policy.run);
  assert.equal(artifact.workflow_run.head_sha, policy.controller);
  assert.equal(artifact.workflow_run.repository_id, repositoryId);
  assert.equal(artifact.workflow_run.head_repository_id, repositoryId);
  assert.equal(job.id, policy.job);
  assert.equal(job.run_id, policy.run);
  assert.equal(job.run_attempt, 1);
  assert.equal(job.head_sha, policy.controller);
  assert.equal(job.status, "completed");
  assert.equal(job.conclusion, policy.outcome);
  assert(Array.isArray(job.steps));
  const numbers = new Set<number>();
  for (const step of job.steps) {
    object(step);
    assert(
      typeof step.number === "number" &&
        Number.isSafeInteger(step.number) &&
        step.number > 0 &&
        !numbers.has(step.number),
    );
    numbers.add(step.number);
    assert.equal(step.status, "completed");
    assert(typeof step.name === "string" && typeof step.conclusion === "string");
  }
  const stepName =
    policy.outcome === "success"
      ? "Execute exact native and public edit API correctness laws"
      : "Retain fresh ordinary and text-equivalent symbolized ELF plus assembly";
  const steps = job.steps.filter((x) => {
    object(x);
    return x.name === stepName;
  });
  assert.equal(steps.length, 1);
  object(steps[0]);
  assert.equal(steps[0].conclusion, policy.outcome);
  for (const name of [
    "Strict-check and require fifteen named positive refusal controls",
    policy.outcome === "success"
      ? "Package all partial source native executable and process bytes"
      : "Package all partial source executable and process bytes",
  ]) {
    const required: unknown[] = job.steps.filter((step) => {
      object(step);
      return step.name === name;
    });
    assert.equal(required.length, 1);
    object(required[0]);
    assert.equal(required[0].conclusion, "success");
  }
}
