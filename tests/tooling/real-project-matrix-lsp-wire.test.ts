import { readAutomationPrograms } from "./support/automation-source.ts";
import { restoreWorkflowNames } from "./support/ci-library-paths.ts";
import { restoreVpVersionPin } from "./support/github-workflows.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const read = (file: string) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const originalBytes = read("./fixtures/real-project-matrix-original-67e3.yml");
assert.equal(
  createHash("sha256").update(originalBytes).digest("hex"),
  "3f5650d943dfbb73d9cea41782499c6225938d7ce4330549d4c27f7f90ea267c",
);
const prefix =
  "node tests/differential/build-receipt.ts\n" +
  'node tests/tooling/support/lsp/verify-session-captures.ts snapshot "$FIXTURE_REPORT_DIR/lsp-wire-before.json"\n' +
  "printf '%s\\n' 'Lifecycle timings include passive raw RPC recording; they are not paired performance acceptance.' > \"$FIXTURE_REPORT_DIR/lsp-wire-timing-policy.txt\"\n";

test("passive native LSP capture retains the complete original Matrix workflow", () => {
  const original = parse(originalBytes);
  const current = parse(
    restoreWorkflowNames(readAutomationPrograms(".github/workflows/real-project-matrix.yml")),
  );
  // Every setup-vp step now passes the pinned Vite+ CLI version.
  for (const [id, job] of Object.entries(current.jobs))
    restoreVpVersionPin(job.steps ?? [], original.jobs[id]?.steps);
  // Core tools and the divergence report qualify Vize on the checker the LSP
  // step pins, never on a fixture's own declared native preview.
  const pinnedChecker =
    "${{ github.workspace }}/node_modules/@typescript/typescript-linux-x64/lib/tsc";
  for (const id of ["core_tools", "typecheck_divergence"]) {
    const step = current.jobs["real-project-matrix"].steps.find(
      (candidate: { id?: string }) => candidate.id === id,
    );
    assert.equal(step.env.CORSA_PATH, pinnedChecker, id);
    delete step.env.CORSA_PATH;
  }
  assert.deepEqual(original.on.schedule, [{ cron: "37 5 * * 0" }]);
  assert.deepEqual(current.on.schedule, [{ cron: "37 5 * * *" }]);
  current.on.schedule = original.on.schedule;
  // Only the explicit nonempty selector changes scope. Invert its exact additive
  // wiring before comparing every original tool, gate, upload and timeout below.
  assert.deepEqual(current.on.workflow_dispatch.inputs.project, {
    description: "Optional exact fixture ID for a scoped diagnostic; empty runs the full matrix",
    required: false,
    default: "",
    type: "string",
  });
  delete current.on.workflow_dispatch.inputs.project;
  assert.equal(
    current.concurrency.group,
    "real-project-matrix-${{ github.ref }}${{ inputs.project && format('-scoped-{0}', inputs.project) || '' }}",
  );
  current.concurrency.group = original.concurrency.group;
  assert.equal(
    current.jobs["real-project-matrix"].env.FIXTURE_SHARD_COUNT,
    "${{ matrix.shardCount || '22' }}",
  );
  current.jobs["real-project-matrix"].env.FIXTURE_SHARD_COUNT =
    original.jobs["real-project-matrix"].env.FIXTURE_SHARD_COUNT;
  assert.match(current["run-name"], /inputs\.project && 'scoped-diagnostic' \|\| /);
  // Descriptive labels preserve the numeric fixture, cache and artifact routing.
  const matrixJob = current.jobs["real-project-matrix"];
  assert.equal(matrixJob.name, "real projects (${{ matrix.name }})");
  assert.equal(matrixJob.needs, "plan-projects");
  assert.equal(matrixJob.strategy.matrix, "${{ fromJSON(needs.plan-projects.outputs.matrix) }}");
  assert.equal(
    current.jobs["plan-projects"].outputs.matrix,
    "${{ steps.projects.outputs.matrix }}",
  );
  delete current.jobs["plan-projects"];
  delete matrixJob.needs;
  matrixJob.name = original.jobs["real-project-matrix"].name;
  matrixJob.strategy.matrix = original.jobs["real-project-matrix"].strategy.matrix;
  const steps = current.jobs["real-project-matrix"].steps;
  const oldSteps = original.jobs["real-project-matrix"].steps;
  // The report successor passed both immutable Rust references in run 39022693865.
  // Accept only the complete historical or qualified Node step, then invert
  // that one executable before the unchanged whole-workflow comparison.
  const lint = steps.find((step) => step.id === "lint_divergence");
  const oldLint = oldSteps.find((step) => step.id === "lint_divergence");
  assert.ok(lint && oldLint);
  const rustCommand = "rust-script tools/commands/fixtures/lint-divergence-report.rs";
  const nodeCommand = "node tools/commands/fixtures/lint-divergence-report.ts";
  assert.equal(oldLint.run.split(rustCommand).length, 2);
  const nodeRun = [
    `${nodeCommand} \\`,
    '  --shard-index "$FIXTURE_SHARD_INDEX" --shard-count "$FIXTURE_SHARD_COUNT" \\',
    '  --all-mapped-rules --measure-coverage-gap --budget-mode "$LINT_DIVERGENCE_MODE" \\',
    "  --vize-bin target/ci/vize --timeout-ms 600000 \\",
    '  --output-dir "$FIXTURE_REPORT_DIR"',
    'test -s "$FIXTURE_REPORT_DIR/lint-divergence-summary.json"',
    "",
  ].join("\n");
  // #13066 bounds the ESLint baseline memory: one diagnostic-only input, the
  // shard limits, a resource record and report hashes around the same command.
  assert.deepEqual(current.on.workflow_dispatch.inputs.lint_baseline_reference_mode, {
    description: "ESLint scorecard memory mode; unbounded-6g is diagnostic only",
    required: false,
    default: "bounded",
    type: "choice",
    options: ["bounded", "unbounded-6g"],
  });
  delete current.on.workflow_dispatch.inputs.lint_baseline_reference_mode;
  const unbounded = "inputs.lint_baseline_reference_mode == 'unbounded-6g'";
  const boundedEnv = {
    LINT_BASELINE_REFERENCE_MODE: "${{ inputs.lint_baseline_reference_mode || 'bounded' }}",
    LINT_BASELINE_SHARD_MAX_BYTES: "8388608",
    LINT_BASELINE_SHARD_MAX_FILES: "32",
    LINT_BASELINE_SHARD_MAX_OUTPUT_BYTES: "268435456",
    NODE_OPTIONS: `\${{ ${unbounded} && '--max-old-space-size=6144' || '' }}`,
    VIZE_LINT_BASELINE_PROGRESS: "1",
    VIZE_LINT_BASELINE_UNBOUNDED: `\${{ ${unbounded} && '1' || '0' }}`,
  };
  assert.deepEqual(lint.env, { ...oldLint.env, ...boundedEnv });
  for (const key of Object.keys(boundedEnv)) delete lint.env[key];
  const boundedRun = [
    '/usr/bin/time --verbose --output "$FIXTURE_REPORT_DIR/lint-divergence-resource.txt" \\',
    `  ${nodeRun.split("\n").slice(0, 5).join("\n")}`,
    'test -s "$FIXTURE_REPORT_DIR/lint-divergence-summary.json"',
    'LC_ALL=C sha256sum "$FIXTURE_REPORT_DIR"/*-lint-divergence.json \\',
    '  > "$FIXTURE_REPORT_DIR/lint-divergence-hashes.txt"',
    "",
  ].join("\n");
  assert.equal(lint.run, boundedRun);
  lint.run = nodeRun;
  const shardUpload = steps.find(
    (step) => step.with?.name === "real-project-matrix-${{ matrix.shard }}",
  );
  assert.equal(shardUpload?.with["include-hidden-files"], false);
  delete shardUpload.with["include-hidden-files"];
  assert.ok([oldLint.run, nodeRun].includes(lint.run));
  assert.deepEqual(lint, { ...oldLint, run: lint.run });
  lint.run = oldLint.run;
  const publisher = steps.find((step) => step.name === "Publish shard summary");
  const oldPublisher = oldSteps.find((step) => step.name === "Publish shard summary");
  assert.ok(publisher && oldPublisher);
  assert.deepEqual(publisher, {
    ...oldPublisher,
    run: "node tools/ci/commands/github/publish-real-project-shard-summary.ts",
  });
  publisher.run = oldPublisher.run;
  const linterReadiness = steps.findIndex(
    (step) => step.name === "Record linter deletion-readiness evidence",
  );
  assert.equal(linterReadiness, steps.findIndex((step) => step.id === "lint_divergence") + 1);
  assert.deepEqual(steps.splice(linterReadiness, 1)[0], {
    name: "Record linter deletion-readiness evidence",
    if: "${{ !cancelled() }}",
    run: 'node tests/differential/linter-deletion-recorder.ts "$FIXTURE_REPORT_DIR" && test -s "$FIXTURE_REPORT_DIR/linter-deletion-readiness.json"',
  });

  const syntaxHighlighter = steps.find((step) => step.id === "syntax_highlighter");
  const oldSyntaxHighlighter = oldSteps.find((step) => step.id === "syntax_highlighter");
  assert.ok(syntaxHighlighter && oldSyntaxHighlighter);
  assert.deepEqual(syntaxHighlighter, {
    ...oldSyntaxHighlighter,
    env: { SYNTAX_HIGHLIGHTER_TIMEOUT_MS: "600000" },
    run:
      "node --test --test-concurrency=1 \\\n" +
      "  tests/tooling/real-project-syntax-highlighting.test.ts\n" +
      'test -s "$FIXTURE_REPORT_DIR/syntax-highlighter-summary.json"\n',
  });
  syntaxHighlighter.env = oldSyntaxHighlighter.env;
  syntaxHighlighter.run = oldSyntaxHighlighter.run;

  const lsp = steps.find((step) => step.id === "lsp");
  const oldLsp = oldSteps.find((step) => step.id === "lsp");
  assert.ok(lsp && oldLsp);
  assert.deepEqual(lsp.env, {
    ...oldLsp.env,
    VIZE_LSP_REQUIRE_SOURCE_BUILD: "1",
    VIZE_LSP_BUILD_RECIPE: "cargo build --profile ci -p vize",
  });
  assert.equal(lsp.run, prefix + oldLsp.run);
  delete lsp.env.VIZE_LSP_REQUIRE_SOURCE_BUILD;
  delete lsp.env.VIZE_LSP_BUILD_RECIPE;
  lsp.run = lsp.run.slice(prefix.length);

  // A retried network-only fetch and step timeouts sized from green shards.
  const fetch = steps.findIndex((step) => step.name === "Fetch Rust dependencies");
  assert.equal(steps[fetch + 1]?.name, "Build Vize CLI");
  assert.match(steps.splice(fetch, 1)[0].run, /cargo fetch --locked/);
  for (const [id, minutes] of [
    ["core_tools", 60],
    ["lsp", 30],
  ] as const) {
    const step = steps.find((candidate) => candidate.id === id);
    assert.equal(step["timeout-minutes"], minutes, id);
    delete step["timeout-minutes"];
  }

  const formatterReadiness = steps.findIndex(
    (step) => step.name === "Record formatter deletion-readiness evidence",
  );
  assert.equal(formatterReadiness, steps.findIndex((step) => step.id === "glyph") + 1);
  assert.deepEqual(steps.splice(formatterReadiness, 1)[0], {
    name: "Record formatter deletion-readiness evidence",
    if: "${{ !cancelled() }}",
    run:
      'node tests/differential/formatter-deletion-verifier.mjs "$FIXTURE_REPORT_DIR"\n' +
      'test -s "$FIXTURE_REPORT_DIR/formatter-deletion-readiness.json"\n',
  });

  const misskey = steps.findIndex(
    (step) => step.name === "Classify pinned Misskey generated diagnostics",
  );
  assert.ok(misskey >= 0);
  assert.deepEqual(steps.splice(misskey, 1)[0], {
    name: "Classify pinned Misskey generated diagnostics",
    if: "${{ !cancelled() && contains(matrix.name, 'misskey') }}",
    env: {
      CORSA_PATH: "${{ github.workspace }}/node_modules/@typescript/typescript-linux-x64/lib/tsc",
      VIZE_TEST_MISSKEY_GENERATED_DIAGNOSTICS_9516: "1",
      VIZE_TEST_REQUIRE_TSGO: "1",
      VIZE_TEST_FIX_HISTORY_CAPTURE_DIR:
        "${{ github.workspace }}/${{ env.FIXTURE_REPORT_DIR }}/misskey-generated-diagnostics-9516",
    },
    run: "cargo test --locked --profile ci -p vize_canon --lib pinned_misskey_preserves_current_and_tuple_diagnostic_boundaries -- --nocapture --test-threads=1",
  });

  const integrity = steps.findIndex((step) => step.name === "Validate source-bound LSP wire");
  assert.equal(integrity, steps.findIndex((step) => step.id === "lsp") + 1);
  assert.deepEqual(steps.splice(integrity, 1)[0], {
    name: "Validate source-bound LSP wire",
    if: "${{ always() }}",
    run: 'node tests/tooling/support/lsp/verify-session-captures.ts verify "$FIXTURE_REPORT_DIR/lsp-wire-before.json" "$FIXTURE_REPORT_DIR/lsp-wire-integrity.json"',
  });

  const index = steps.findIndex((step) => step.name === "Upload source-bound LSP wire evidence");
  assert.ok(index >= 0);
  const [wire] = steps.splice(index, 1);
  assert.deepEqual(wire, {
    name: "Upload source-bound LSP wire evidence",
    if: "${{ always() }}",
    uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
    with: {
      name: "real-project-lsp-wire-${{ matrix.shard }}-${{ github.sha }}",
      path: "target/differential/lsp-sessions\n" + "target/ci/vize.differential-build.json\n",
      "if-no-files-found": "error",
      "retention-days": 30,
    },
  });
  // Reduction, promotion and issue filing run once per canonical observer in
  // the reusable divergence workflow.
  for (const [observer, evidence] of [
    ["dom", "canonical-corpus-dom"],
    ["ssr", "canonical-corpus-ssr-pug"],
    ["reach", "canonical-corpus-reach"],
  ]) {
    assert.deepEqual(current.jobs[`${observer}-divergence`], {
      if: "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
      needs: "davinci-dom-corpus",
      permissions: {
        contents: "write",
        actions: "read",
        issues: "write",
        "pull-requests": "write",
      },
      uses: "./.github/workflows/canonical-corpus-divergence.yml",
      with: { observer, evidence },
    });
    delete current.jobs[`${observer}-divergence`];
  }
  assert.deepEqual(current.permissions, { contents: "read" });
  current.permissions = original.permissions;
  const corpus = current.jobs["davinci-dom-corpus"];
  assert.deepEqual(corpus.permissions, {
    contents: "read",
    actions: "read",
    checks: "read",
  });
  corpus.permissions = original.jobs["davinci-dom-corpus"].permissions;
  // The release-gated title also names the exact
  // release dispatch beside the original enforced and observational titles.
  assert.match(
    original["run-name"],
    /'enforced' \|\| 'observational' \}\} @ \$\{\{ github\.sha \}\}$/,
  );
  assert.match(
    current["run-name"],
    /'enforced' \|\|[\s\S]*'release-gated'\) \|\| 'observational' \}\} @ \$\{\{ github\.sha \}\}$/,
  );
  current["run-name"] = original["run-name"];
  // The release asset recovery moved the pinned Wild download behind a local
  // action. Authenticate that single ownership change before restoring the
  // archived third-party action for the whole-workflow comparison.
  const wildStepName = "Setup Wild linker";
  const oldWild = oldSteps.find((step) => step.name === wildStepName);
  const wild = steps.find((step) => step.name === wildStepName);
  assert.ok(oldWild && wild);
  assert.deepEqual(wild, {
    ...oldWild,
    uses: "./.github/actions/setup-wild-http-recovery",
  });
  wild.uses = oldWild.uses;
  // These fixture commands moved from the archived Rust scripts to their
  // qualified Node successors. Authenticate each complete command before
  // restoring the archived steps for the whole-workflow comparison.
  for (const [name, run] of [
    [
      "Install pinned typecheck baseline dependencies",
      "node --experimental-strip-types tools/commands/fixtures/typecheck-dependency-prepare.ts \\\n" +
        '  --output-dir "$FIXTURE_REPORT_DIR" \\\n' +
        '  --shard-index "$FIXTURE_SHARD_INDEX" \\\n' +
        '  --shard-count "$FIXTURE_SHARD_COUNT" \\\n' +
        "  --timeout-ms 600000\n",
    ],
    [
      "Audit formatter waiver owners",
      "node tools/support/compat/fixtures/glyph-corpus-waiver-audit.ts \\\n" +
        '  --output "$FIXTURE_REPORT_DIR/glyph-waiver-issues.json"\n',
    ],
  ] as const) {
    const oldStep = oldSteps.find((step) => step.name === name);
    const step = steps.find((candidate) => candidate.name === name);
    assert.ok(oldStep && step);
    assert.deepEqual(step, { ...oldStep, run });
    step.run = oldStep.run;
  }
  // The matrix reader and final verdict also moved to their qualified Node
  // successors. Authenticate the exact executable-only replacements before
  // restoring the archived commands for the whole-workflow comparison.
  const hydration = steps.find((step) => step.name === "Select and hydrate fixture shard");
  assert.ok(hydration);
  assert.match(
    hydration.run,
    /fixtures_csv="\$\(IFS=,; printf '%s' "\$\{fixture_paths\[\*\]\}"\)"/,
  );
  assert.match(
    hydration.run,
    /node tools\/support\/compat\/fixtures\/fixture-fetch\.ts fetch --jobs 4 --fixtures "\$fixtures_csv"/,
  );
  hydration.run = hydration.run.replace(
    /\n\s*fixtures_csv="\$\(IFS=,; printf '%s' "\$\{fixture_paths\[\*\]\}"\)"\n\s*node tools\/support\/compat\/fixtures\/fixture-fetch\.ts fetch --jobs 4 --fixtures "\$fixtures_csv"/,
    '\n  git submodule update --init --depth 1 -- "${fixture_paths[@]}"',
  );
  for (const [name, rustCommand, nodeCommand] of [
    [
      "Select and hydrate fixture shard",
      "rust-script tools/commands/fixtures/tool-matrix-report.rs",
      "node tools/support/compat/fixtures/tool-matrix-report.ts",
    ],
    [
      "Exercise real projects with every core tool",
      "rust-script tools/commands/fixtures/tool-matrix-report.rs",
      "node tools/support/compat/fixtures/tool-matrix-report.ts",
    ],
    [
      "Enforce all real-project surface verdicts",
      "rust-script tools/commands/fixtures/real-project-surface-verdict.rs",
      "node tools/commands/fixtures/real-project-surface-verdict.ts",
    ],
  ] as const) {
    const oldStep = oldSteps.find((step) => step.name === name);
    const step = steps.find((candidate) => candidate.name === name);
    assert.ok(oldStep && step);
    assert.equal(oldStep.run.split(rustCommand).length, 2);
    assert.equal(step.run.split(nodeCommand).length, 2);
    assert.equal(step.run.includes(rustCommand), false);
    const normalizeRunBlock = (run: string) =>
      run
        .split("\n")
        .map((line) => line.trimStart())
        .join("\n")
        .replace(/^\n+|\n+$/g, "");
    assert.equal(
      normalizeRunBlock(step.run.replace(nodeCommand, rustCommand)),
      normalizeRunBlock(oldStep.run),
    );
    assert.deepEqual({ ...step, run: oldStep.run }, oldStep);
    step.run = oldStep.run;
  }
  // Retire only the unused compiler bootstrap; keep the archived workflow whole.
  const moon = "./.github/actions/setup-moonbit";
  const moonIndex = oldSteps.findIndex((step) => step.uses === moon);
  assert.equal(oldSteps.filter((step) => step.uses === moon).length, 1);
  assert.deepEqual(oldSteps[moonIndex], { uses: moon });
  assert.equal(
    steps.some((step) => step.uses === moon),
    false,
  );
  assert.deepEqual(steps[moonIndex], oldSteps[moonIndex + 1]);
  steps.splice(moonIndex, 0, oldSteps[moonIndex]);
  assert.deepEqual(current, original);
});
