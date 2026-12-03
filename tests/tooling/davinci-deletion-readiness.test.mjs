import { readAutomationPrograms, workflowProgram } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { test } from "node:test";
import {
  assessDeletionReadiness,
  deletionDialects,
  deletionProducts,
} from "../differential/deletion-readiness.mjs";
import { observedSourcePacks } from "../differential/deletion-source-scope.ts";

const candidateSha = "c".repeat(40);
const policySha = "a".repeat(64);
const registrySha = "d".repeat(64);
const receiptSha = "b".repeat(64);
const projects = Array.from({ length: 150 }, (_, index) => `project-${index}`);
const checkedInPolicy = JSON.parse(
  fs.readFileSync(
    new URL("../../docs/davinci/plan/deletion-readiness-policy.json", import.meta.url),
  ),
);
const checkedInRegistry = JSON.parse(
  fs.readFileSync(new URL("../_fixtures/vue-ecosystem-fixtures.json", import.meta.url)),
);
const adapters = Object.fromEntries(
  deletionProducts.map((product) => [
    product,
    {
      requiredStages: ["product"],
      verifyBuildReceipt: (report, sourceRevision) => report.sourceRevision === sourceRevision,
      verifyObservation: (observation) => observation?.executed === true,
      verifyComparison: (row) =>
        row.comparison?.state === "equal" && row.comparison?.checked === true,
    },
  ]),
);

function entry(product, tier, sourceRevision) {
  const target = product === "formatter" ? "fmt" : "primary";
  const cases = (tier === "T1" ? deletionDialects : projects).map((name, index) => ({
    id: `${product}/${tier.toLowerCase()}/${name.replaceAll(".", "-")}`,
    state: "active",
    targets: [target],
    ...(tier === "T2" ? { projectId: name } : {}),
    dialectCoverage: {
      state: "verified",
      evidence: [{ dialects: [deletionDialects[index % deletionDialects.length]] }],
    },
  }));
  const rows = cases.map((fixture) => ({
    id: fixture.id,
    target,
    legacy: { state: "completed" },
    native: {
      state: "completed",
      observation: { executed: true },
      provenance: {
        scope: "whole-product",
        sourceRevision,
        buildReceiptSha256: receiptSha,
        contributions: [
          {
            stage: "product",
            implementation: "native",
            factOrigin: "native",
            fallback: false,
          },
        ],
      },
    },
    comparison: { state: "equal", checked: true },
  }));
  return {
    loaded: { manifest: { product }, cases, manifestSha256: policySha },
    report: {
      schema: "vize.differential.result",
      version: 1,
      product,
      manifestSha256: policySha,
      sourceRevision,
      buildReceiptSha256: receiptSha,
      rows,
      summary: { plannedCases: cases.length },
    },
  };
}

function checkpoint(day, sourceRevision, tiers) {
  return {
    day,
    sourceRevision,
    policySha256: policySha,
    registrySha256: registrySha,
    runs: Object.fromEntries(tiers.map((tier, index) => [tier, index + 1])),
    runAttempts: Object.fromEntries(tiers.map((tier) => [tier, 1])),
    tiers: Object.fromEntries(
      tiers.map((tier) => [
        tier,
        Object.fromEntries(
          deletionProducts.map((product) => [product, entry(product, tier, sourceRevision)]),
        ),
      ]),
    ),
  };
}

function completeEvidence() {
  return withCanonicalScopes({
    policy: {
      minimumStableDays: 7,
      maximumGapDays: 7,
      dialects: [...deletionDialects],
      targets: Object.fromEntries(
        deletionProducts.map((product) => [product, [product === "formatter" ? "fmt" : "primary"]]),
      ),
    },
    projectIds: projects,
    candidate: checkpoint("2026-09-28", candidateSha, ["T1", "T2"]),
    history: [
      checkpoint("2026-09-14", "e".repeat(40), ["T2"]),
      checkpoint("2026-09-21", "f".repeat(40), ["T2"]),
    ],
    headSha: candidateSha,
    today: "2026-09-28",
    policySha256: policySha,
    registrySha256: registrySha,
    adapters,
    verifyRun: (runId) => Number.isSafeInteger(runId) && runId > 0,
  });
}

function withCanonicalScopes(evidence) {
  const catalogs = new Map();
  for (const snapshot of [evidence.candidate, ...evidence.history]) {
    for (const tier of Object.keys(snapshot.tiers)) {
      catalogs.set(`${snapshot.sourceRevision}/${tier}`, {
        schema: "vize.deletion-source-scope",
        version: 1,
        sourceRevision: snapshot.sourceRevision,
        tier,
        runId: snapshot.runs[tier],
        runAttempt: snapshot.runAttempts?.[tier],
        packs: observedSourcePacks(snapshot, tier),
      });
    }
  }
  evidence.verifySourceScope = (snapshot, tier) =>
    structuredClone(catalogs.get(`${snapshot.sourceRevision}/${tier}`));
  return evidence;
}

const codes = (evidence) =>
  new Set(assessDeletionReadiness(evidence).blockers.map((item) => item.code));

void test("complete exact-candidate and stable scheduled evidence can satisfy the deletion gate", () => {
  const result = assessDeletionReadiness(completeEvidence());
  assert.equal(result.ready, true, JSON.stringify(result.blockers.slice(0, 5)));

  const recovered = completeEvidence();
  const older = checkpoint("2026-09-07", "9".repeat(40), ["T2"]);
  older.tiers.T2.compiler.report.rows[0].native.state = "unsupported";
  recovered.history.unshift(older);
  assert.equal(
    assessDeletionReadiness(recovered).ready,
    true,
    "failures before the stability window expire",
  );
});

void test("missing, forged and fallback evidence never gets native deletion credit", () => {
  const missing = completeEvidence();
  delete missing.candidate.tiers.T1.linter;
  assert(codes(missing).has("missing-result"));

  const omitted = completeEvidence();
  omitted.candidate.tiers.T1.compiler.report.rows.pop();
  assert(codes(omitted).has("invalid-result"));

  const fallback = completeEvidence();
  fallback.candidate.tiers.T1.compiler.report.rows[0].native.provenance.contributions[0].fallback = true;
  assert(codes(fallback).has("non-native"));

  const mismatch = completeEvidence();
  mismatch.history[0].tiers.T2.lsp.report.rows[0].comparison.checked = false;
  assert(codes(mismatch).has("non-equivalent"));

  const untrusted = completeEvidence();
  untrusted.history[0].runs.T2 = 0;
  assert(codes(untrusted).has("run-provenance"));
});

function splitEvidencePacks(evidence) {
  for (const snapshot of [evidence.candidate, ...evidence.history]) {
    for (const products of Object.values(snapshot.tiers)) {
      for (const [product, entry] of Object.entries(products)) {
        const middle = Math.ceil(entry.loaded.cases.length / 2);
        products[product] = {
          packs: Object.fromEntries(
            ["first", "second"].map((name, index) => {
              const cases = entry.loaded.cases.slice(index * middle, (index + 1) * middle);
              const ids = new Set(cases.map((fixture) => fixture.id));
              return [
                name,
                {
                  loaded: { ...entry.loaded, cases },
                  report: {
                    ...entry.report,
                    rows: entry.report.rows.filter((row) => ids.has(row.id)),
                    summary: { plannedCases: cases.length },
                  },
                },
              ];
            }),
          ),
        };
      }
    }
  }
  return withCanonicalScopes(evidence);
}

void test("all packs are verified independently while tier coverage spans their union", () => {
  const evidence = splitEvidencePacks(completeEvidence());
  assert.deepEqual(assessDeletionReadiness(evidence), { ready: true, blockers: [] });

  const fallback = splitEvidencePacks(completeEvidence());
  fallback.candidate.tiers.T1.compiler.packs.second.report.rows[0].native.provenance.contributions[0].fallback = true;
  assert(codes(fallback).has("non-native"));
  assert(
    assessDeletionReadiness(fallback).blockers.some((blocker) =>
      blocker.detail.includes("/compiler/second/"),
    ),
  );

  const missing = splitEvidencePacks(completeEvidence());
  delete missing.history[0].tiers.T2.lsp.packs.second;
  assert(codes(missing).has("missing-project"));
  delete missing.candidate.tiers.T1.compiler.packs.second;
  assert(codes(missing).has("missing-dialect"));

  const receipt = splitEvidencePacks(completeEvidence());
  receipt.adapters = {
    ...receipt.adapters,
    compiler: {
      ...receipt.adapters.compiler,
      verifyBuildReceipt: (report) => report.rows[0].native.observation.executed === true,
    },
  };
  receipt.candidate.tiers.T1.compiler.packs.second.report.rows[0].native.observation.executed = false;
  assert(
    codes(receipt).has("build-receipt"),
    "a valid first pack cannot authorize the second pack",
  );
});

void test("checkpoint source run attempts reach the existing provenance verifier", () => {
  const evidence = completeEvidence();
  evidence.candidate.runAttempts = { T1: 2, T2: 3 };
  evidence.verifyRun = (_id, tier, _sha, _day, attempt) =>
    tier !== "T1" || attempt === undefined || attempt === 1;
  assert(codes(evidence).has("run-provenance"));
  const legacy = completeEvidence();
  delete legacy.history[0].runAttempts;
  assert(
    codes(legacy).has("run-provenance"),
    "legacy layout without an original attempt never earns stability credit",
  );
});

void test("only stability observations require scheduled source executions", () => {
  const evidence = completeEvidence(),
    checks = [];
  evidence.verifyRun = (...args) => {
    checks.push(args);
    return true;
  };
  assert.equal(assessDeletionReadiness(evidence).ready, true);
  assert.deepEqual(
    checks.map(([id, tier, , , , scheduledOnly]) => [id, tier, scheduledOnly]),
    [
      [1, "T1", false],
      [2, "T2", false],
      [1, "T2", true],
      [1, "T2", true],
    ],
  );
});

void test("canonical scope is required independently of native product verifiers", () => {
  const complete = completeEvidence();
  complete.policy.minimumStableDays = 30;
  complete.history = [
    "2026-08-17",
    "2026-08-24",
    "2026-08-31",
    "2026-09-07",
    "2026-09-14",
    "2026-09-21",
  ].map((day, index) => checkpoint(day, String(index + 1).repeat(40), ["T2"]));
  withCanonicalScopes(complete);
  assert.equal(assessDeletionReadiness(complete).ready, true);
  complete.candidate.claimedCanonicalScope = complete.verifySourceScope(complete.candidate, "T1");
  delete complete.verifySourceScope;
  const result = assessDeletionReadiness(complete);
  assert.equal(result.ready, false);
  assert.deepEqual(
    result.blockers.map((blocker) => blocker.code),
    ["source-scope"],
  );
});

void test("a wholly missing canonical pack blocks even when every tier label remains covered", () => {
  const evidence = completeEvidence();
  const original = evidence.candidate.tiers.T1.compiler;
  evidence.candidate.tiers.T1.compiler = {
    packs: { first: original, second: structuredClone(original) },
  };
  withCanonicalScopes(evidence);
  assert.equal(assessDeletionReadiness(evidence).ready, true);
  delete evidence.candidate.tiers.T1.compiler.packs.second;
  const result = assessDeletionReadiness(evidence);
  assert.equal(result.ready, false);
  assert(
    result.blockers.some(
      (blocker) =>
        blocker.code === "source-scope" &&
        blocker.detail.includes("missing canonical pack compiler/second"),
    ),
  );
  assert(
    !result.blockers.some((blocker) =>
      ["missing-target", "missing-dialect", "missing-project"].includes(blocker.code),
    ),
  );
});

void test("scope and stability cannot pass on reduced plans or selective projects", () => {
  const scope = completeEvidence();
  scope.policy.targets.typechecker = [];
  scope.policy.dialects.pop();
  scope.history[0].tiers.T2.compiler.loaded.cases.pop();
  scope.history[0].tiers.T2.compiler.report.rows.pop();
  scope.history[0].tiers.T2.compiler.report.summary.plannedCases--;
  const scopeCodes = codes(scope);
  assert(scopeCodes.has("target-policy"));
  assert(scopeCodes.has("dialect-policy"));
  assert(scopeCodes.has("missing-project"));

  const tierDialect = completeEvidence();
  tierDialect.candidate.tiers.T1.compiler.loaded.cases[0].dialectCoverage.evidence = [
    { dialects: ["js"] },
  ];
  assert(codes(tierDialect).has("missing-dialect"), "T2 cannot cover a T1 dialect hole");

  const unstable = completeEvidence();
  unstable.policy.maximumGapDays = 6;
  unstable.candidate.sourceRevision = "0".repeat(40);
  unstable.history[0].registrySha256 = "0".repeat(64);
  const unstableCodes = codes(unstable);
  assert(unstableCodes.has("stability-history"));
  assert(unstableCodes.has("candidate-sha"));
  assert(unstableCodes.has("scope-drift"));
});

void test("approved product targets match the published acceptance adapters", () => {
  const manifests = {
    compiler: [
      "compiler/sfc-fix-history.manifest.json",
      "compiler/ssr-fix-history.manifest.json",
      "compiler/vapor-fix-history.manifest.json",
    ],
    linter: ["linter/manifest.json"],
    formatter: ["formatter/manifest.json"],
    typechecker: ["typechecker/manifest.json"],
    lsp: ["lsp/manifest.json"],
  };
  const fixtureRoot = new URL("../_fixtures/differential/", import.meta.url);
  for (const product of deletionProducts) {
    const targets = new Set();
    for (const manifest of manifests[product]) {
      const parsed = JSON.parse(fs.readFileSync(new URL(manifest, fixtureRoot), "utf8"));
      assert.equal(parsed.product, product);
      for (const fixture of parsed.cases) {
        for (const target of fixture.targets) targets.add(target);
      }
    }
    assert.deepEqual(
      checkedInPolicy.targets[product],
      [...targets].sort((left, right) => left.localeCompare(right)),
      `${product} target policy drifted from its published adapter`,
    );
  }
});

void test("the deletion denominator retains the complete 150-project registry", () => {
  const projectIds = checkedInRegistry.projects.map((project) => project.id);
  assert.equal(projectIds.length, 150);
  assert.equal(new Set(projectIds).size, 150);

  const reduced = completeEvidence();
  reduced.projectIds.pop();
  assert(codes(reduced).has("project-registry"));
});

void test("current repository state is explicitly blocked without native product evidence", () => {
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [
          "tests/differential/check-deletion-readiness.mjs",
          "/nonexistent/deletion-evidence",
          candidateSha,
        ],
        { encoding: "utf8", stdio: "pipe" },
      ),
    (error) => {
      const output = error.stderr.toString();
      assert.doesNotMatch(output, /stability-policy/);
      assert.match(output, /product-verifier/);
      assert.equal((output.match(/product-verifier/g) ?? []).length, 4);
      assert.doesNotMatch(output, /deletion blocked \[product-verifier\]: formatter:/);
      for (const product of ["compiler", "linter", "typechecker", "lsp"]) {
        assert.match(output, new RegExp(`deletion blocked \\[product-verifier\\]: ${product}:`));
      }
      assert.match(output, /candidate-evidence/);
      assert.match(output, /candidate-sha/);
      assert.match(output, /stability-history/);
      assert.match(output, /deletion blocked \[evidence\]: No T1\/T2 observations/);
      assert.doesNotMatch(output, /target-policy/);
      assert.doesNotMatch(output, /span at least null days/);
      assert.match(output, /observations must span at least 30 days/);
      assert.match(output, /Trusted canonical full-source pack catalog verifier/);
      assert.match(output, /deletion readiness failed: 10 blocker\(s\)/);
      return true;
    },
  );
});

void test("unmet deletion readiness runs only on explicit Actions dispatch", () => {
  const workflow = readAutomationPrograms(
    new URL("../../.github/workflows/level-deletion-readiness.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  (pull_request|push|schedule|merge_group):/m);
  const predicate = workflowProgram("level-deletion-readiness", workflow, "check-evidence-run.jq");
  assert.match(workflow, /jq -e --arg sha "\$GITHUB_SHA"/u);
  assert.deepEqual(predicate.trim().split(/\s+and\s+/u), [
    ".head_sha == $sha",
    '.conclusion == "success"',
    '.path == ".github/workflows/real-project-matrix.yml"',
    '(.event == "schedule" or .event == "workflow_dispatch")',
  ]);
  assert.match(workflow, /check-deletion-readiness\.mjs/);
});
