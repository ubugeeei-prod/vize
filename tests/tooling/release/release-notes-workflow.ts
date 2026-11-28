import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

type Job = {
  env?: Record<string, string>;
  steps?: Array<{
    name?: string;
    uses?: string;
    run?: string;
    if?: string;
    with?: Record<string, unknown>;
  }>;
};

/** Preserve the release-note source, dependency, ordering, and publication contract. */
export function assertReleaseNotesWorkflow(): void {
  const workflow = parse(
    readFileSync(new URL("../../../.github/workflows/release.yml", import.meta.url), "utf8"),
  ) as { jobs: Record<string, Job> };
  const job = workflow.jobs["github-release"];
  const steps = job.steps ?? [];
  const node = steps.findIndex((step) => step.uses?.startsWith("actions/setup-node@"));
  const notes = steps.findIndex((step) => step.name === "Generate release notes");
  const packageManager = steps.findIndex((step) => step.name === "Setup release-note dependencies");
  const install = steps.findIndex((step) => step.name === "Install release-note dependencies");
  const create = steps.findIndex((step) => step.name === "Upload assets to draft release");
  assert.equal(
    steps[notes]?.run,
    'node tools/support/release/github_release_notes.ts "$RELEASE_TAG" "$RELEASE_SHA" "$RUNNER_TEMP/release-notes.md"',
  );
  assert.equal(job.env?.RELEASE_SHA, "${{ needs.version.outputs.sha }}");
  assert.equal(steps[create]?.with?.body_path, "${{ runner.temp }}/release-notes.md");
  assert.equal(steps[create]?.with?.generate_release_notes, false);
  assert.ok(node >= 0 && node < notes && notes < create);
  assert.ok(packageManager > node && packageManager < install && install < notes);
  assert.ok(steps[packageManager]?.uses?.startsWith("voidzero-dev/setup-vp@"));
  assert.equal(steps[packageManager]?.with?.["node-version-file"], "package.json");
  assert.equal(steps[packageManager]?.with?.["run-install"], false);
  assert.equal(
    steps[install]?.run,
    "node tools/support/github/vp-install.ts --filter './tools...'",
  );
  assert.equal(steps[packageManager]?.if, steps[notes]?.if);
  assert.equal(steps[install]?.if, steps[notes]?.if);
  const read = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
  const preflight = read(".github/workflows/release-contracts.yml");
  const tests = read(".github/scripts/workflows/release-contracts/test-release-pipeline.sh");
  for (const file of ["release/release-notes", "drop-in-claim-scope"])
    assert.ok(tests.includes(`  tests/tooling/${file}.test.ts \\\n`), file);
  for (const input of [
    ".github/workflows/release*.yml",
    ".github/release-notes/drop-in-scope.md",
    "tests/tooling/drop-in-claim-scope.test.ts",
  ]) {
    assert.ok(preflight.includes(`      - "${input}"\n`));
  }
  const scope = readFileSync(
    new URL("../../../.github/release-notes/drop-in-scope.md", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(scope, /0\.\d+\.\d+|^## (?!Drop-in scope$)/m);
}
