import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expected, loadCases, sha256 } from "./lsp-cases.ts";
import { array, object, parse } from "./lsp-session.ts";
import { loadRevisions, revisionExpected, revisionPacketSha256 } from "./lsp-revisions.ts";
import { planFor, inferenceProtocol } from "./balanced.ts";
import { verifyCurrentRuleOracle } from "./current-rule-oracle.ts";
const [driverArg, headArg, evidenceArg] = process.argv.slice(2);
assert.ok(driverArg && headArg && evidenceArg, "driver-root candidate-root evidence-directory");
const driver = resolve(driverArg),
  head = resolve(headArg),
  evidence = resolve(evidenceArg);
const cases = loadCases(driver);
const revisions = loadRevisions(driver);
const historical = loadRevisions(driver, "historical");
assert.equal(cases.scenarios.length, 8);
for (const candidate of cases.scenarios) {
  const records = historical.get(candidate.id);
  assert.ok(records);
  assert.equal(records[0].source, candidate.source);
  assert.equal(records[0].requests.length, candidate.requests.length);
  for (const [index, request] of records[0].requests.entries())
    for (const side of ["base", "head"] as const)
      assert.deepEqual(
        revisionExpected(request, side, "${workspace}"),
        expected(candidate, candidate.requests[index], side, "${workspace}", 7),
      );
}
const scenario = cases.scenarios.find((candidate) => candidate.id === "script-crlf-versioned");
assert.ok(scenario);
const fixture = join(head, "tests/_fixtures/differential/lsp/versioned-script-suppression-6876");
assert.equal(readFileSync(join(fixture, "App.vue.txt"), "utf8"), scenario.source);
const specification = object(parse(readFileSync(join(fixture, "case.json"), "utf8")));
const expectedPin = object(specification.expected);
assert.equal(expectedPin.source, "responses.expected.json");
const publishedBytes = readFileSync(join(fixture, "responses.expected.json"));
assert.equal(sha256(publishedBytes), expectedPin.sha256);
const published = array(parse(publishedBytes.toString("utf8")));
const derived = scenario.requests.map((request) => ({
  params: request.params,
  result: expected(scenario, request, "head", "${workspace}", 1),
}));
assert.deepEqual(
  derived,
  published,
  "CRLF supporting-client envelope must match the committed complete oracle",
);
mkdirSync(evidence, { recursive: true });
verifyCurrentRuleOracle(driver, join(driver, "base"), head, evidence);
writeFileSync(
  join(evidence, "protocol-preflight.json"),
  JSON.stringify(
    {
      pins: cases.pins,
      committedCandidateOracleSha256: expectedPin.sha256,
      revisionPacketSha256,
      documentVersions: [7, 8, 1],
      callsPerSample: 128,
      plan: planFor(4),
      inferenceProtocol,
      sameBinaryControls: true,
      cases: cases.scenarios.map((candidate) => ({
        id: candidate.id,
        sourceSha256: sha256(candidate.source),
        requests: candidate.requests.length,
        documentChanges: candidate.documentChanges,
        revisions: revisions.get(candidate.id)?.map((revision) => ({
          version: revision.version,
          sourceSha256: revision.sourceSha256,
          targets: revision.targetDiagnostics.length,
          requests: revision.requests.length,
        })),
      })),
    },
    null,
    2,
  ) + "\n",
);
