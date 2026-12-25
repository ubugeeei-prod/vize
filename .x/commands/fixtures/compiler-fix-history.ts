import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertCompilerSuccessors,
  type CompilerSuccessorReference,
} from "./compiler-successors.ts";
import { roleFolderPath } from "../../support/role-move-source.ts";

// This is an audit index, never a denominator or an execution certificate.
export const HISTORY_REVISION = "9aaa1fe458a09e0d0c6604dc8835ccf7c737d943";
export const HISTORY_CRATES = [
  "vize_atelier_core",
  "vize_atelier_dom",
  "vize_atelier_ssr",
  "vize_atelier_vapor",
  "vize_atelier_sfc",
  "vize_atelier_jsx",
  "vize_armature",
  "vize_croquis",
];
// The index names every file by its path at that revision, which the packages
// have left since; `current` finds the file where it is today.
const current = (root: string, recorded: string) => path.join(root, roleFolderPath(recorded));
const INDEX = "docs/davinci/plan/compiler-fix-history.tsv";
const RECEIPT = "docs/davinci/plan/compiler-fix-history-index.json";
const REVIEWS = "docs/davinci/plan/compiler-fix-history-reviews.json";
export const COHORT = "crates/vize_atelier_sfc/tests/fixtures/compile-history/cases.json";
// JSX/TSX fixes compile through vize_atelier_jsx, which depends on the SFC
// crate, so their oracles run in that crate's own runner.
export const JSX_COHORT = "crates/vize_atelier_jsx/tests/fixtures/jsx-history/cases.json";
export const COHORTS: readonly string[] = [COHORT, JSX_COHORT];
export const DISPOSITIONS =
  "crates/vize_atelier_sfc/tests/fixtures/compile-history/dispositions.json";
const PINNED = "current-api-pinned";
const NO_BEHAVIOR = "no-compile-behavior";
const FIX = /^fix(?:\([^)]*\))?!?:/;
const digest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function git(root: string, args: string[], input?: string): string {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    input,
    maxBuffer: 32 * 1024 * 1024,
  });
}

type CaseReference = { id: string; evidence: string };
type ScopeReview = {
  fixCommit: string;
  caseId: string;
  coveredRequirements: string[];
  remainingScope: string[];
};
type PinnedArtifact = { path: string; sha256: string };
type ReviewDocument = {
  schema: string;
  version: number;
  manifests: string[];
  scope: string;
  reviews: ScopeReview[];
};
type DifferentialFixture = {
  id: string;
  state: string;
  targets: string[];
  inputs: { files: PinnedArtifact[] };
  options: PinnedArtifact;
  reference: PinnedArtifact;
  referenceHistory?: CompilerSuccessorReference[];
  currentReference?: CompilerSuccessorReference;
  historicalObservation: PinnedArtifact;
  provenance: {
    commits: { sha: string; role: string }[];
    witness: { path: string; symbol: string };
  };
  comparison: { contract: string; requiredFacets: string[] };
};
type DifferentialManifest = {
  schema: string;
  version: number;
  product: string;
  cases: DifferentialFixture[];
};
const MERGE_ORIGINS = new Map([
  ["0de7787aeac48a931e15bc590a3e3b803286dcb8", "14a4ff375bc1a31dac829da5c650347353130331"],
]);

const SFC_RESULT_FACETS = [
  "code",
  "css",
  "map",
  "errors",
  "warnings",
  "bindings",
  "macroArtifacts",
];
const REVIEW_TARGETS = {
  dom: {
    contract: "compiler-complete-public-sfc-result-v1",
    facets: SFC_RESULT_FACETS,
  },
  ssr: {
    contract: "compiler-complete-public-ssr-result-v1",
    facets: ["code", "preamble", "map", "diagnostics"],
  },
  vapor: {
    contract: "compiler-complete-public-vapor-result-v1",
    facets: ["code", "templates", "map", "errorMessages"],
  },
} as const;

function assertPinnedArtifact(root: string, artifact: PinnedArtifact) {
  assert.match(artifact.path, /^[a-zA-Z0-9_./-]+$/);
  assert.match(artifact.sha256, /^[a-f0-9]{64}$/);
  const bytes = fs.readFileSync(path.join(root, artifact.path));
  assert.equal(digest(bytes), artifact.sha256, `stale pinned artifact: ${artifact.path}`);
}

function reviewedScopes(root: string, links: Map<string, CaseReference[]>) {
  const reviewBytes = fs.readFileSync(current(root, REVIEWS), "utf8");
  const document = JSON.parse(reviewBytes) as ReviewDocument;
  assert.equal(document.schema, "vize.compiler.fix-history-reviews");
  assert.equal(document.version, 2);
  assert.equal(typeof document.scope, "string");
  assert(document.scope.length > 0);
  assert(Array.isArray(document.manifests));
  assert(document.manifests.length > 0);
  assert.equal(new Set(document.manifests).size, document.manifests.length);
  assert(document.manifests.every((manifest) => /^[a-zA-Z0-9_./-]+$/.test(manifest)));
  assert(Array.isArray(document.reviews));

  const manifests = document.manifests.map((manifestPath) => {
    const bytes = fs.readFileSync(path.join(root, manifestPath), "utf8");
    const manifest = JSON.parse(bytes) as DifferentialManifest;
    assert.equal(manifest.schema, "vize.differential.manifest");
    assert.equal(manifest.version, 1);
    assert.equal(manifest.product, "compiler");
    assert(Array.isArray(manifest.cases));
    return { path: manifestPath, sha256: digest(bytes), manifest };
  });
  const cases = new Map<string, DifferentialFixture>();
  for (const { manifest } of manifests)
    for (const fixture of manifest.cases) {
      assert(!cases.has(fixture.id), `duplicate differential case: ${fixture.id}`);
      cases.set(fixture.id, fixture);
    }
  const reviews = new Map<string, ScopeReview>();

  for (const review of document.reviews) {
    assert.match(review.fixCommit, /^[a-f0-9]{40}$/);
    assert.equal(typeof review.caseId, "string");
    assert(review.caseId.length > 0);
    assert(Array.isArray(review.coveredRequirements));
    assert(review.coveredRequirements.length > 0);
    assert(review.coveredRequirements.every((requirement) => requirement.length > 0));
    assert(Array.isArray(review.remainingScope));
    assert(
      review.remainingScope.length > 0,
      `${review.caseId} must retain explicit remaining scope`,
    );
    assert(review.remainingScope.every((remaining) => remaining.length > 0));
    assert(!reviews.has(review.fixCommit), `duplicate reviewed fix: ${review.fixCommit}`);

    const reference = links
      .get(review.fixCommit)
      ?.find((candidate) => candidate.id === review.caseId);
    assert(reference, `review lacks an explicit fixture provenance link: ${review.caseId}`);
    const fixture = cases.get(review.caseId);
    assert(fixture, `reviewed case is absent from the differential manifest: ${review.caseId}`);
    assert.equal(fixture.state, "active");
    assert.equal(fixture.targets.length, 1);
    const target = fixture.targets[0] as keyof typeof REVIEW_TARGETS;
    const targetContract = REVIEW_TARGETS[target];
    assert(targetContract, `unsupported compiler review target: ${target}`);
    assert.equal(fixture.comparison.contract, targetContract.contract);
    assert.deepEqual(fixture.comparison.requiredFacets, targetContract.facets);
    assert(
      fixture.provenance.commits.some(
        (commit) => commit.sha === review.fixCommit && commit.role === "fix",
      ),
      `manifest provenance does not bind ${review.caseId} to ${review.fixCommit}`,
    );
    assert.equal(typeof fixture.provenance.witness.path, "string");
    assert.equal(typeof fixture.provenance.witness.symbol, "string");
    const witness = fs.readFileSync(path.join(root, fixture.provenance.witness.path), "utf8");
    assert(
      witness.includes(fixture.provenance.witness.symbol),
      `missing authored witness symbol: ${fixture.provenance.witness.symbol}`,
    );
    for (const artifact of [
      ...fixture.inputs.files,
      fixture.options,
      fixture.reference,
      fixture.historicalObservation,
    ])
      assertPinnedArtifact(root, artifact);
    assertCompilerSuccessors(root, fixture);
    reviews.set(review.fixCommit, review);
  }

  return {
    path: REVIEWS,
    sha256: digest(reviewBytes),
    manifests: manifests.map(({ path: manifestPath, sha256 }) => ({
      path: manifestPath,
      sha256,
    })),
    reviews,
  };
}

export function validateHistoryReviews(root: string) {
  return reviewedScopes(root, fixtureReferences(root));
}

// Only explicit provenance links count. A commit subject or changed snapshot
// does not establish that its original input or complete target bytes survive.
function fixtureReferences(root: string): Map<string, CaseReference[]> {
  const links = new Map<string, CaseReference[]>();
  const packs = [
    "crates/vize_atelier_sfc/tests/fixtures/fix-history/provenance.json",
    "crates/vize_atelier_sfc/tests/fixtures/fix-history/diagnostic-provenance.json",
    "crates/vize_atelier_sfc/tests/fixtures/fix-history/map-diagnostic-input-provenance.json",
    "crates/vize_atelier_sfc/tests/fixtures/fix-history/next-provenance.json",
    "crates/vize_atelier_ssr/tests/fixtures/fix-history/input-provenance.json",
    "crates/vize_atelier_ssr/tests/fixtures/fix-history-next/input-provenance.json",
    "crates/vize_atelier_vapor/tests/fixtures/fix-history/input-provenance.json",
    "crates/vize_atelier_vapor/tests/fixtures/fix-history-next/input-provenance.json",
  ];
  for (const pack of packs) {
    if (!fs.existsSync(current(root, pack))) continue;
    const document = JSON.parse(fs.readFileSync(current(root, pack), "utf8"));
    assert(Array.isArray(document.cases), `missing provenance cases: ${pack}`);
    for (const fixture of document.cases) {
      const fixes: string[] = fixture.fixCommits ?? [fixture.fixCommit];
      assert.equal(typeof fixture.id, "string");
      const target = pack.match(/^crates\/vize_atelier_(sfc|ssr|vapor)\//)?.[1];
      assert(target, `unknown compiler provenance target: ${pack}`);
      const fixtureId = fixture.id.startsWith("compiler/")
        ? fixture.id
        : `compiler/${target}/${fixture.id}`;
      for (const fix of fixes) {
        assert.match(fix, /^[a-f0-9]{40}$/);
        const cases = links.get(fix) ?? [];
        cases.push({ id: fixtureId, evidence: pack });
        links.set(fix, cases);
      }
    }
  }
  for (const cohort of COHORTS)
    for (const fixture of readCohort(root, cohort)) {
      const cases = links.get(fixture.history) ?? [];
      cases.push({ id: `compiler/current-api/${fixture.id}`, evidence: cohort });
      links.set(fixture.history, cases);
    }
  return links;
}

// Current public API oracles: one authored input per case, every result field
// snapshotted by crates/vize_atelier_sfc/tests/compile_history.rs.
export function readCohort(
  root: string,
  cohort: string = COHORT,
): { id: string; history: string }[] {
  const cases = JSON.parse(fs.readFileSync(current(root, cohort), "utf8"));
  assert(Array.isArray(cases), `${cohort} must be an array`);
  const ids = new Set<string>();
  for (const fixture of cases) {
    assert.match(fixture.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert(!ids.has(fixture.id), `duplicate compile-history case: ${fixture.id}`);
    ids.add(fixture.id);
    assert.match(fixture.history, /^[a-f0-9]{40}$/);
  }
  return cases;
}

// Fix subjects whose behavior has no compiled-output effect, each with the
// reason and the current tests that cover what the commit changed.
export function readDispositions(root: string): Map<string, string> {
  const document = JSON.parse(fs.readFileSync(current(root, DISPOSITIONS), "utf8"));
  assert.equal(document.schema, "vize.compiler.fix-history-dispositions");
  assert.equal(document.version, 1);
  const states = new Map<string, string>();
  for (const row of document.rows) {
    assert.match(row.fixCommit, /^[a-f0-9]{40}$/);
    assert.equal(row.state, NO_BEHAVIOR);
    assert(typeof row.reason === "string" && row.reason.length > 0, row.fixCommit);
    assert(Array.isArray(row.coveredBy), row.fixCommit);
    assert(!states.has(row.fixCommit), `duplicate disposition: ${row.fixCommit}`);
    states.set(row.fixCommit, row.state);
  }
  return states;
}

export function collectHistory(root: string) {
  assert.equal(
    git(root, ["rev-parse", "--is-shallow-repository"]).trim(),
    "false",
    "a complete local Git graph is required; no network fetch is implicit",
  );
  const scopes = HISTORY_CRATES.map((name) => `crates/${name}`);
  const args = [
    "log",
    "--full-history",
    "--format=%H%x09%P%x09%s",
    HISTORY_REVISION,
    "--",
    ...scopes,
  ];
  const raw = git(root, args);
  const commits = raw
    .trimEnd()
    .split("\n")
    .map((line) => {
      const [sha, parents, ...subject] = line.split("\t");
      return { sha, parents: parents.split(" ").filter(Boolean), subject: subject.join("\t") };
    });
  const fixes = commits.filter((commit) => FIX.test(commit.subject));
  const nonMergeFixes = fixes.filter((commit) => commit.parents.length < 2);
  const links = fixtureReferences(root);
  const reviewed = reviewedScopes(root, links);
  const dispositions = readDispositions(root);
  const rows = nonMergeFixes.map((commit) => {
    const paths = git(root, ["show", "--format=", "--name-only", commit.sha, "--", ...scopes])
      .trimEnd()
      .split("\n")
      .filter(Boolean);
    const patch = git(root, ["show", "--format=", "--no-ext-diff", commit.sha, "--", ...scopes]);
    const patchId = git(root, ["patch-id", "--stable"], patch).trim().split(" ")[0] || null;
    const references = links.get(commit.sha) ?? [];
    return {
      ...commit,
      paths,
      patchId,
      witnessCandidates: paths.filter((file) =>
        /(?:\/tests(?:\/|\.rs)|_tests\.rs$|\.snap$)/.test(file),
      ),
      references,
      scopeReview: reviewed.reviews.get(commit.sha) ?? null,
      review: reviewed.reviews.has(commit.sha)
        ? "fixture-linked;bounded-semantic-scope-reviewed;whole-fix-review-pending"
        : references.some((reference) => COHORTS.includes(reference.evidence))
          ? PINNED
          : references.length
            ? "fixture-linked;target-and-semantic-review-pending"
            : (dispositions.get(commit.sha) ?? "semantic-review-pending"),
    };
  });
  const indexedFixes = new Set(rows.map((row) => row.sha));
  const ids = new Set<string>();
  for (const cohort of COHORTS)
    for (const fixture of readCohort(root, cohort)) {
      assert(indexedFixes.has(fixture.history), `${fixture.id} names a non-indexed fix`);
      assert(!ids.has(fixture.id), `duplicate current-API case across cohorts: ${fixture.id}`);
      ids.add(fixture.id);
    }
  for (const sha of dispositions.keys()) {
    assert(indexedFixes.has(sha), `disposition names a non-indexed fix: ${sha}`);
    assert(!links.has(sha), `a fixture-linked fix cannot also be dispositioned: ${sha}`);
  }
  const indexed = new Set(rows.map((row) => row.sha));
  const nonIndexedFixtureReferences = [...links]
    .filter(([sha]) => !indexed.has(sha))
    .map(([sha, references]) => {
      const sourceCommit = MERGE_ORIGINS.get(sha);
      if (sourceCommit) {
        const mergePatch = git(root, ["diff", `${sha}^1`, sha, "--", ...scopes]);
        const sourcePatch = git(root, ["show", "--format=", sourceCommit, "--", ...scopes]);
        const mergePatchId = git(root, ["patch-id", "--stable"], mergePatch).trim().split(" ")[0];
        assert.equal(
          git(root, ["patch-id", "--stable"], sourcePatch).trim().split(" ")[0],
          mergePatchId,
        );
        const row = rows.find((candidate) => candidate.sha === sourceCommit);
        assert(row, "reviewed merge source is absent from the pinned census");
        if (row.review === "semantic-review-pending") {
          row.review = "fixture-linked-via-reviewed-merge;target-and-semantic-review-pending";
        }
        row.references.push(...references);
      }
      return {
        sha,
        subject: git(root, ["show", "-s", "--format=%s", sha]).trim(),
        references,
        sourceCommit: sourceCommit ?? null,
        review: sourceCommit
          ? "merge-source-patch-equivalence-verified;target-review-pending"
          : "semantic-scope-review-pending",
      };
    });
  return { root, raw, commits, fixes, rows, nonIndexedFixtureReferences, reviewed };
}

export function renderHistory(history: ReturnType<typeof collectHistory>) {
  const groups = new Map<string, string[]>();
  for (const row of history.rows) {
    if (!row.patchId) continue;
    groups.set(row.patchId, [...(groups.get(row.patchId) ?? []), row.sha]);
  }
  const sanitize = (value: string) => value.replace(/[\t\r\n]/g, " ");
  const columns = [
    "fix_sha",
    "subject",
    "touched_paths",
    "changed_witness_candidates",
    "fixture_references",
    "review",
    "patch_equivalent_candidates",
  ];
  const body = history.rows.map((row) =>
    [
      row.sha,
      row.subject,
      row.paths.join(";"),
      row.witnessCandidates.join(";"),
      row.references.map((ref) => `${ref.id}@${ref.evidence}`).join(";"),
      row.review,
      row.patchId ? (groups.get(row.patchId) ?? []).filter((sha) => sha !== row.sha).join(";") : "",
    ]
      .map((value) => sanitize(value) || "-")
      .join("\t"),
  );
  const index = `${columns.join("\t")}\n${body.join("\n")}\n`;
  const receipt = {
    schema: "vize.compiler.fix-history-index",
    version: 4,
    sourceRevision: HISTORY_REVISION,
    paths: HISTORY_CRATES.map((name) => `crates/${name}`),
    command: [
      "git",
      "log",
      "--full-history",
      "--format=%H%x09%P%x09%s",
      HISTORY_REVISION,
      "--",
      ...HISTORY_CRATES.map((name) => `crates/${name}`),
    ],
    historySha256: digest(history.raw),
    touchingCommits: history.commits.length,
    conventionalFixSubjects: history.fixes.length,
    nonMergeFixSubjects: history.rows.length,
    fixtureLinkedFixSubjects: history.rows.filter((row) => row.references.length).length,
    boundedReviewedFixtureScopes: history.rows.filter((row) => row.scopeReview).length,
    currentApiPinnedFixSubjects: history.rows.filter((row) => row.review === PINNED).length,
    noCompileBehaviorFixSubjects: history.rows.filter((row) => row.review === NO_BEHAVIOR).length,
    currentApiCohort: {
      path: COHORT,
      sha256: digest(fs.readFileSync(current(history.root, COHORT))),
    },
    jsxApiCohort: {
      path: JSX_COHORT,
      sha256: digest(fs.readFileSync(current(history.root, JSX_COHORT))),
    },
    dispositions: {
      path: DISPOSITIONS,
      sha256: digest(fs.readFileSync(current(history.root, DISPOSITIONS))),
    },
    wholeFixReviewedSubjects: 0,
    wholeFixReviewPendingSubjects: history.rows.length,
    reviewLedger: {
      path: history.reviewed.path,
      sha256: history.reviewed.sha256,
      differentialManifests: history.reviewed.manifests,
    },
    nonIndexedFixtureReferences: history.nonIndexedFixtureReferences,
    patchEquivalentGroups: [...groups.values()].filter((group) => group.length > 1),
    index: { path: INDEX, sha256: digest(index) },
    semanticDenominator: null,
    nativeAcceptance: 0,
    limitations: [
      "The original 609-fix snapshot has no verified source revision.",
      "Changed witness paths and stable patch equivalence are candidates, not coverage or automatic duplicate exclusions.",
      "Fixture references cover only their recorded entrypoint, target, options and public output facets.",
      "Sixteen fixture scopes (ten SFC, five SSR and one Vapor) have bounded semantic review; every fix subject retains whole-fix target and dialect review pending.",
      "Historical or local execution does not certify current Actions or a native route.",
      "current-api-pinned rows pin today's complete public result for authored inputs of the fix; they are legacy regression evidence, not native acceptance.",
    ],
  };
  return { index, receipt: `${JSON.stringify(receipt, null, 2)}\n` };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  const mode = process.argv[2];
  assert(
    ["--write", "--check"].includes(mode),
    "usage: vp node .x/commands/fixtures/compiler-fix-history.ts --write|--check",
  );
  const rendered = renderHistory(collectHistory(root));
  for (const [relative, bytes] of [
    [INDEX, rendered.index],
    [RECEIPT, rendered.receipt],
  ]) {
    if (mode === "--write") fs.writeFileSync(current(root, relative), bytes);
    else {
      const actual = fs.readFileSync(current(root, relative), "utf8");
      if (relative === RECEIPT)
        assert.deepEqual(
          JSON.parse(actual),
          JSON.parse(bytes),
          `stale history receipt: ${relative}`,
        );
      else assert.equal(actual, bytes, `stale history index: ${relative}`);
    }
  }
  const receipt = JSON.parse(rendered.receipt);
  console.log(
    JSON.stringify({
      nonMergeFixSubjects: receipt.nonMergeFixSubjects,
      fixtureLinkedFixSubjects: receipt.fixtureLinkedFixSubjects,
      boundedReviewedFixtureScopes: receipt.boundedReviewedFixtureScopes,
      wholeFixReviewedSubjects: receipt.wholeFixReviewedSubjects,
      semanticDenominator: null,
      nativeAcceptance: 0,
    }),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
