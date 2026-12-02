import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { jsonArray, jsonRecord, positiveInteger } from "./deletion-evidence-schema.ts";
import {
  qualifiedIdentityFromUnknown,
  type QualifiedSourceIdentity,
} from "./qualified-source-schema.ts";
import {
  verifyQualifiedProducer,
  type QualifiedProducerAssessment,
  type QualifiedProducerInput,
} from "./qualified-source.ts";

export type QualifiedApiRead = (route: string) => unknown;

export interface QualifiedSourceApiEvidence {
  run: unknown;
  jobs: { total_count: number; jobs: unknown[] };
  commit: unknown;
}

export function ghQualifiedApiRead(route: string): unknown {
  const output = execFileSync("gh", ["api", "--method", "GET", route], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const value: unknown = JSON.parse(output);
  return value;
}

export function fetchQualifiedSourceApi(
  context: QualifiedSourceIdentity,
  read: QualifiedApiRead = ghQualifiedApiRead,
): QualifiedSourceApiEvidence {
  const identity = qualifiedIdentityFromUnknown(context);
  const root = `repos/${identity.repository}`;
  const endpointRun = `${root}/actions/runs/${identity.runId}`;
  const current = jsonRecord(read(endpointRun), "current original source run");
  assert.equal(current.id, identity.runId, "source API run differs");
  assert.equal(current.run_attempt, identity.runAttempt, "original source attempt was superseded");
  const endpoint = `${root}/actions/runs/${identity.runId}/attempts/${identity.runAttempt}/jobs`;
  let total: number | undefined;
  const jobs: unknown[] = [];
  const ids = new Set<number>();
  for (let page = 1; ; page++) {
    const response = jsonRecord(read(`${endpoint}?per_page=100&page=${page}`), "source jobs page");
    const count = response.total_count;
    assert(typeof count === "number" && Number.isSafeInteger(count) && count >= 0);
    if (total === undefined) total = count;
    assert.equal(count, total, "source jobs changed during pagination");
    const rows = jsonArray(response.jobs, "source jobs page rows");
    assert(rows.length <= 100, "source API page exceeds its requested size");
    for (const value of rows) {
      const id = positiveInteger(jsonRecord(value, "source API job").id, "source API job ID");
      assert(!ids.has(id), "duplicate source API job/page");
      ids.add(id);
      jobs.push(value);
    }
    assert(jobs.length <= total, "source API returned more jobs than its inventory");
    if (jobs.length === total) break;
    assert(rows.length > 0, "source API pagination ended before its full inventory");
  }
  const commit = read(`${root}/git/commits/${identity.sourceRevision}`);
  const run = read(endpointRun);
  const final = jsonRecord(run, "original source run after pagination");
  assert.equal(final.id, identity.runId, "source API run changed during pagination");
  assert.equal(
    final.run_attempt,
    identity.runAttempt,
    "original attempt changed during pagination",
  );
  return { run, jobs: { total_count: total, jobs }, commit };
}

export function authenticateQualifiedProducer(
  input: Pick<QualifiedProducerInput, "plan" | "receipt" | "expectation">,
  read: QualifiedApiRead = ghQualifiedApiRead,
): QualifiedProducerAssessment {
  try {
    const evidence = fetchQualifiedSourceApi(input.expectation, read);
    return verifyQualifiedProducer({ ...input, ...evidence });
  } catch (error) {
    return { ready: false, blockers: [error instanceof Error ? error.message : String(error)] };
  }
}
