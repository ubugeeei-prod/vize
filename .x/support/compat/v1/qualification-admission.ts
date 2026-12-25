import assert from "node:assert/strict";

import {
  admitV1ExactCandidate,
  admitV1ExactCandidateHost,
  buildV1ExactCandidateHostPlan,
  V1_EXACT_CANDIDATE_BUNDLE_SCHEMA,
  type V1ExactCandidateReceiptBundle,
} from "./exact-candidate.ts";
import {
  admitV1FiveCaseReceipts,
  validateV1FiveCaseReceiptBundles,
  type V1FiveCaseReceiptBundle,
} from "./five-case-receipts.ts";
import { buildV1SupportMatrix } from "./support-matrix.ts";

type Matrix = ReturnType<typeof buildV1SupportMatrix>;

export interface V1QualificationIdentity {
  candidate: string;
  run: number;
  runAttempt: number;
}

/** Join both independently validated receipt families before deciding readiness. */
export function admitV1Qualification(
  matrix: Matrix,
  identity: V1QualificationIdentity,
  fiveCaseBundles: readonly V1FiveCaseReceiptBundle[],
  hostBundles: readonly V1ExactCandidateReceiptBundle[],
) {
  assert.match(identity.candidate, /^[0-9a-f]{40}$/u, "exact candidate SHA");
  assert.ok(Number.isSafeInteger(identity.run) && identity.run > 0, "candidate run");
  assert.ok(
    Number.isSafeInteger(identity.runAttempt) && identity.runAttempt > 0,
    "candidate attempt",
  );
  validateV1FiveCaseReceiptBundles(matrix, fiveCaseBundles);
  for (const bundle of fiveCaseBundles) {
    assert.equal(bundle.sourceSha, identity.candidate, `${bundle.id}: source SHA`);
    assert.equal(bundle.candidateSha, identity.candidate, `${bundle.id}: candidate SHA`);
    assert.equal(bundle.mode, "release", `${bundle.id}: mode`);
    assert.equal(bundle.runId, identity.run, `${bundle.id}: candidate run`);
    assert.equal(bundle.runAttempt, identity.runAttempt, `${bundle.id}: candidate attempt`);
  }
  const fiveCase = admitV1FiveCaseReceipts(
    matrix,
    { sourceSha: identity.candidate, candidateSha: identity.candidate, mode: "release" },
    fiveCaseBundles,
  );
  const receipts = hostBundles.flatMap((bundle) => {
    assert.equal(bundle.schema, V1_EXACT_CANDIDATE_BUNDLE_SCHEMA, "host bundle schema");
    return bundle.receipts;
  });
  const hostBundle = { schema: V1_EXACT_CANDIDATE_BUNDLE_SCHEMA, receipts };
  const run = { run: identity.run, runAttempt: identity.runAttempt };
  const hosts = buildV1ExactCandidateHostPlan(matrix).map(({ id }) =>
    admitV1ExactCandidateHost(matrix, hostBundle, identity.candidate, id, run),
  );
  const host = admitV1ExactCandidate(matrix, identity.candidate, hosts, run);
  const caseGap = fiveCase.knownGaps.find(({ id }) => id === "case-packet-join");
  assert.ok(caseGap, "five-case gap must remain part of the declared inventory");
  const knownGaps = host.knownGaps.map((gap) => (gap.id === "case-packet-join" ? caseGap : gap));
  const blockingGaps = knownGaps.filter(({ state }) => state === "blocking").length;
  const counts = {
    ...host.counts,
    admittedCaseSelectors: fiveCase.counts.admittedCaseSelectors,
    missingCaseSelectors: fiveCase.counts.missingCaseSelectors,
    skippedCaseSelectors: fiveCase.counts.skippedCaseSelectors,
    staleCaseSelectors: fiveCase.counts.staleCaseSelectors,
    unsupportedCaseSelectors: fiveCase.counts.unsupportedCaseSelectors,
    blockingGaps,
  };
  return {
    ...host,
    caseSelectors: fiveCase.caseSelectors,
    fiveCaseAdmission: fiveCase.fiveCaseAdmission,
    knownGaps,
    counts,
    releaseReady:
      counts.admittedCaseSelectors === counts.caseSelectors &&
      counts.completeRequiredRows === counts.requiredRows &&
      blockingGaps === 0,
  };
}
