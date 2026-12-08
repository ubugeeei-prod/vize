import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";
import { stagedSnapshotFiles } from "./support/benchmark-staging.ts";

import { hostedOrBlacksmithExact, workflowJobBody } from "./support/github-workflows.ts";

test("tool benchmark workflow produces docs artifacts, PR comments, and conventional commits", () => {
  const workflow = readAutomationPrograms(".github", "workflows", "03-tool-comparison.yml");
  const benchmarkJob = workflowJobBody(workflow, "tool-benchmark");
  const commentJob = workflowJobBody(workflow, "tool-benchmark-comment");
  const commitJob = workflowJobBody(workflow, "tool-benchmark-commit");

  assert.match(workflow, /\n  workflow_dispatch:\n/);
  assert.match(workflow, /commit_results:[\s\S]*type:\s*boolean[\s\S]*default:\s*false/);
  assert.match(workflow, /VIZE_TOOL_BENCH_FILE_COUNT:/);
  assert.match(workflow, /VIZE_TOOL_BENCH_NUXT_FILE_COUNT:/);
  assert.match(workflow, /musea_file_count:[\s\S]*default:\s*"240"/);
  assert.match(workflow, /VIZE_TOOL_BENCH_MUSEA_FILE_COUNT:/);
  assert.match(workflow, /VIZE_TOOL_BENCH_LARGE_BLOCKS:/);
  const runsOn = benchmarkJob.match(/^\s*runs-on:\s*([^#\s]+)(?:\s*#.*)?$/m)?.[1];
  assert.ok(runsOn, "missing runs-on for the tool-benchmark job");
  assert.match(runsOn, hostedOrBlacksmithExact("ubuntu-24.04"));
  assert.match(benchmarkJob, /contents:\s*read/);
  assert.doesNotMatch(benchmarkJob, /contents:\s*write/);
  assert.doesNotMatch(benchmarkJob, /issues:\s*write/);
  assert.doesNotMatch(benchmarkJob, /uses:\s*\.\/\.github\/actions\/setup-moonbit/);
  const rustScriptSetupIndex = benchmarkJob.indexOf("uses: ./.github/actions/setup-rust-script");
  const vitePluginBuildIndex = benchmarkJob.indexOf(
    "run: vp run --workspace-root build:vite-plugin",
  );
  assert.ok(rustScriptSetupIndex >= 0, "tool benchmark must install rust-script");
  assert.ok(vitePluginBuildIndex >= 0, "tool benchmark must build the Vite plugin");
  assert.ok(
    rustScriptSetupIndex < vitePluginBuildIndex,
    "tool benchmark must install rust-script before build:vite-plugin",
  );
  assert.match(benchmarkJob, /vp run --workspace-root build:native/);
  // Mapper lanes need the locked hosts and Vue mapper, and the built vize package.
  assert.match(
    benchmarkJob,
    /npm ci --prefix tools\/benchmarks\/typecheck-current-hosts --legacy-peer-deps --ignore-scripts/,
  );
  assert.match(benchmarkJob, /vp run --workspace-root build:vite-plugin/);
  assert.match(benchmarkJob, /vp run --workspace-root build:nuxt-stack/);
  assert.match(
    benchmarkJob,
    /node tools\/benchmarks\/scripts\/generate\.mjs "\$VIZE_TOOL_BENCH_FILE_COUNT"/,
  );
  // Only the harness process gets a larger heap (its in-process Vite builds);
  // NODE_OPTIONS stays empty in the workload job so spawned tools keep defaults.
  assert.match(
    benchmarkJob,
    /node --max-old-space-size=16384 tools\/benchmarks\/scripts\/compare-tools\.mjs/,
  );
  // A plan job lays out the workload job, the full-size type check and one
  // job per smaller type-check size; the merge job joins them before the
  // comment and commit jobs read the single snapshot.
  const parsed = parse(workflow);
  assert.equal(
    parsed.jobs["tool-benchmark"].strategy.matrix,
    "${{ fromJSON(needs.tool-benchmark-plan.outputs.matrix) }}",
  );
  // Spaces, not commas: GitHub reads an unquoted `500,1000` default as one number.
  assert.equal(parsed.on.workflow_dispatch.inputs.check_scales.default, "500 1000 2500 5000 10000");
  assert.match(parsed.env.VIZE_TOOL_BENCH_CHECK_SCALES, /inputs\.check_scales \|\| ''/u);
  assert.match(benchmarkJob, /VIZE_TOOL_BENCH_CHECK_FILE_COUNT: \$\{\{ matrix\.check \}\}/u);
  const plan = workflowJobBody(workflow, "tool-benchmark-plan");
  assert.match(plan, /typecheck-\$size/u);
  assert.match(plan, /is not below check_file_count/u);
  assert.match(benchmarkJob, /typecheck-corpus\.ts "\$VIZE_TOOL_BENCH_CHECK_FILE_COUNT"/);
  assert.match(benchmarkJob, /typecheck\) tasks=check ;;/);
  assert.match(benchmarkJob, /grep -vx check/);
  assert.match(
    benchmarkJob,
    /NODE_OPTIONS: \$\{\{ matrix\.part == 'typecheck' && '--max-old-space-size=65536'/,
  );
  const mergeJob = workflowJobBody(workflow, "tool-benchmark-merge");
  assert.match(mergeJob, /merge-tool-benchmark-parts\.ts/);
  assert.match(mergeJob, /pattern: tool-benchmark-typecheck-\*/u);
  assert.match(mergeJob, /--scale "\$dir\/tool-benchmark-results\.json"/u);
  assert.match(mergeJob, /name: tool-benchmark\n/);
  assert.deepEqual(parsed.jobs["tool-benchmark-comment"].needs, ["tool-benchmark-merge"]);
  assert.deepEqual(parsed.jobs["tool-benchmark-commit"].needs, ["tool-benchmark-merge"]);
  assert.match(benchmarkJob, /--nuxt-file-count "\$VIZE_TOOL_BENCH_NUXT_FILE_COUNT"/);
  assert.match(benchmarkJob, /--musea-file-count "\$VIZE_TOOL_BENCH_MUSEA_FILE_COUNT"/);
  assert.match(benchmarkJob, /--large-blocks "\$VIZE_TOOL_BENCH_LARGE_BLOCKS"/);
  // The label is written into published benchmark metadata, so it has to name
  // the runner the benchmark actually ran on rather than merely be an accepted
  // label: an independent check passes while the two select different pools.
  const activeBenchmarkJob = benchmarkJob.replace(/^\s*#.*$/gm, "");
  const runnerLabel = activeBenchmarkJob.match(/--runner-label "([^"]+)"/)?.[1];
  assert.ok(runnerLabel, "missing --runner-label for the benchmark run");
  assert.match(runnerLabel, hostedOrBlacksmithExact("ubuntu-24.04"));
  assert.equal(runnerLabel, runsOn, "benchmark metadata must record the runner that produced it");
  assert.match(benchmarkJob, /--doc performance-blacksmith\.md/);
  assert.match(benchmarkJob, /name:\s*tool-benchmark/);
  assert.match(benchmarkJob, /tool-benchmark-results\.json/);

  assert.match(
    commentJob,
    /if:\s*\$\{\{\s*github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository\s*\}\}/,
  );
  assert.match(commentJob, /contents:\s*read/);
  assert.match(commentJob, /issues:\s*write/);
  assert.match(commentJob, /pull-requests:\s*write/);
  assert.match(commentJob, /ref:\s*\$\{\{\s*github\.event\.pull_request\.base\.sha\s*\}\}/);
  assert.match(commentJob, /name:\s*tool-benchmark/);
  assert.match(
    commentJob,
    /BENCHMARK_COMMENT_KEY:\s*tool-\$\{\{\s*github\.event\.pull_request\.head\.sha\s*\}\}/,
  );
  assert.match(
    commentJob,
    /node tools\/benchmarks\/scripts\/comment-pr\.mjs --body tool-benchmark-summary\.md --comment-key "\$BENCHMARK_COMMENT_KEY"/,
  );

  // The snapshot commit job only fires on manual non-main branches; scheduled
  // main runs publish artifacts without trying to push back.
  assert.match(
    commitJob,
    /if:\s*\$\{\{\s*!cancelled\(\) && needs\.tool-benchmark-merge\.result == 'success' && github\.event_name == 'workflow_dispatch' && inputs\.commit_results && startsWith\(github\.ref, 'refs\/heads\/'\) && github\.ref_name != 'main'\s*\}\}/,
  );
  assert.match(commitJob, /contents:\s*write/);
  assert.match(
    commitJob,
    /publish-snapshot\.mjs --json tool-benchmark-artifact\/tool-benchmark-results\.json/,
  );
  assert.match(commitJob, /publish-snapshot\.mjs --check/);
  const step = parse(workflow).jobs["tool-benchmark-commit"].steps.find(
    (step: { name?: string }) => step.name === "Commit benchmark snapshot",
  );
  const expectedFiles = [
    // Every generated chart: three charts in five locales, light and dark.
    ...["overview", "typecheck", "vite-dev"].flatMap((chart) =>
      ["en", "ja", "zh-CN", "fr", "pt-BR"].flatMap((locale) =>
        ["light", "dark"].map((theme) => `docs/public/benchmarks/${chart}-${locale}-${theme}.svg`),
      ),
    ),
    "docs/content/benchmarks.md",
    "docs/content/index.md",
    ...["ja", "zh-CN", "fr", "pt-BR"].map((locale) => `docs/content/${locale}/index.md`),
    ...["ja", "zh-CN", "fr", "pt-BR"].map((locale) => `docs/content/${locale}/benchmarks.md`),
    ...["linux", "darwin", "win32"].flatMap((platform) => [
      `tools/benchmarks/results/portable-public-${platform}.json`,
      `tools/benchmarks/results/portable-public-${platform}/package-lock.json`,
    ]),
    "README.md",
    "tools/benchmarks/results/tool-benchmark-latest.json",
    ...["", "ja/", "zh-CN/", "fr/", "pt-BR/"].flatMap((locale) =>
      ["performance", "performance-blacksmith"].map(
        (page) => `docs/content/${locale}architecture/${page}.md`,
      ),
    ),
  ].sort();
  assert.deepEqual(stagedSnapshotFiles(step.run, expectedFiles), expectedFiles);
  assert.match(commitJob, /git commit -m "docs: update blacksmith benchmark snapshot"/);
  assert.match(commitJob, /VIZE_BENCH_REF: \$\{\{\s*github\.ref_name\s*\}\}/);
  assert.match(commitJob, /git push origin "HEAD:refs\/heads\/\$VIZE_BENCH_REF"/);
  assert.doesNotMatch(commitJob, /codex/i);
});

test("tool benchmark workflow publishes scheduled artifacts without pushing to protected main", () => {
  const workflow = readAutomationPrograms(".github", "workflows", "03-tool-comparison.yml");

  // A weekly cron keeps benchmark artifacts fresh without directly refreshing
  // tools/benchmarks/results/tool-benchmark-latest.json from the protected main branch.
  assert.match(workflow, /\n  schedule:\n/);
  assert.match(workflow, /- cron:\s*"41 5 \* \* 1"/);
});

test("portable public-release lanes run independently without building source products", () => {
  const source = readAutomationPrograms(".github", "workflows", "03-tool-comparison.yml");
  const workflow = parse(source);
  const portable = workflow.jobs["portable-release"];
  assert.deepEqual(
    portable.strategy.matrix.include.map((row: { os: string }) => row.os),
    ["linux", "macos", "windows"],
  );
  assert.match(portable.if, /inputs.public_version != ''/);
  assert.match(workflow.jobs["tool-benchmark-plan"].if, /inputs.portable_only != true/);
  assert.match(workflow.jobs["tool-benchmark"].if, /needs\.tool-benchmark-plan\.result == 'success'/u);
  assert.match(workflow.concurrency.group, /inputs.portable_only/);
  assert.match(JSON.stringify(portable.steps), /portable-release-ci.ts/);
  assert.doesNotMatch(JSON.stringify(portable.steps), /cargo|build:native|build:vite-plugin/);
});
