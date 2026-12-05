import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const source = readFileSync(
  new URL("../../../../.github/workflows/pr-performance-observation.yml", import.meta.url),
  "utf8",
);
const pkl = readFileSync(
  new URL(
    "../../../../tools/config/pkl/workflows/checks/pr-performance-observation.pkl",
    import.meta.url,
  ),
  "utf8",
);
function validate(text) {
  assert(
    text.startsWith(
      "# DO NOT EDIT. Generated from tools/config/pkl/workflows/checks/pr-performance-observation.pkl.\n",
    ),
  );
  const jobs = text.split("\njobs:\n")[1];
  assert(jobs);
  assert.deepEqual(
    [...jobs.matchAll(/^  ([a-z_]+):$/gmu)].map((row) => row[1]),
    ["observe", "template_key_source_counters", "ordinary_markup_abi"],
  );
  assert.match(jobs, /    if: "?github\.event_name == 'pull_request'"?\n/u);
  assert(
    jobs.includes(
      "    if: github.event_name == 'workflow_dispatch' && inputs.template_key_source_counters && !inputs.ordinary_markup_abi\n",
    ),
  );
  const block = jobs.split("\n  ordinary_markup_abi:\n")[1];
  assert(block);
  assert(
    block.includes(
      "    if: github.event_name == 'workflow_dispatch' && inputs.ordinary_markup_abi && !inputs.template_key_source_counters\n",
    ),
  );
  assert(block.includes("    runs-on: blacksmith-16vcpu-ubuntu-2404\n"));
  assert(block.includes("    timeout-minutes: 240\n"));
  assert.match(
    block,
    /path: head\n\s+ref: \$\{\{ env\.HEAD_SHA \}\}\n\s+fetch-depth: 0\n\s+persist-credentials: false/u,
  );
  assert.equal((block.match(/uses: actions\/checkout@/gu) ?? []).length, 3);
  assert.match(block, /targets: x86_64-unknown-linux-gnu,i686-unknown-linux-gnu/u);
  assert.deepEqual(
    [
      ...block.matchAll(
        /run: node driver\/tools\/benchmarks\/observers\/ordinary_markup_abi\/(?:run|bootstrap)\.mjs (\w+)/gu,
      ),
    ].map((row) => row[1]),
    ["prepare", "install", "controls", "build", "capture", "collect"],
  );
  assert.equal((block.match(/\n\s+run:/gu) ?? []).length, 6);
  assert.doesNotMatch(
    block,
    /wild|sticky-cache|actions\/cache|pr-performance-observation\.ts|markup_reuse|--warmups|--runs|RSS|GNU.time|\|\||\| /u,
  );
  assert.match(
    block,
    /uses: actions\/upload-artifact@[a-f0-9]{40}\n\s+if: always\(\)\n\s+with:\n\s+name: ordinary-markup-abi-[^\n]+\n\s+path: ordinary-markup-abi\/\n\s+include-hidden-files: true\n\s+if-no-files-found: warn\n\s+retention-days: 90/u,
  );
  return block;
}
test("prospective ordinary ABI workflow is exclusive,source-bound,actual32/64 and partial hidden retention scoped", () => {
  validate(source);
  assert(pkl.includes("`include-hidden-files` = true"));
  assert(pkl.includes('`fetch-depth` = if (role == "head") 0 else 1'));
  assert(pkl.includes("ordinary_markup_abi {"));
});
test("dispatch/executable scope, source ancestry, hidden exclusion, manual stock fallback and duplicate phase mutations reject", () => {
  for (const changed of [
    source.replace("&& !inputs.template_key_source_counters\n", "\n"),
    source.replace("&& !inputs.ordinary_markup_abi\n", "\n"),
    source.replace("include-hidden-files: true", "include-hidden-files: false"),
    source.replace("path: ordinary-markup-abi/", "path: ./"),
    source.replaceAll(
      /(path: head\n\s+ref: \$\{\{ env\.HEAD_SHA \}\}\n\s+)fetch-depth: 0/gu,
      "$1fetch-depth: 1",
    ),
    source.replace(
      "ordinary_markup_abi/bootstrap.mjs collect",
      "scripts/pr-performance-observation.ts --runs 5",
    ),
    source + "\n  extra_manual:\n    if: true\n",
    source.replace(
      "ordinary_markup_abi/bootstrap.mjs capture",
      "ordinary_markup_abi/bootstrap.mjs build",
    ),
  ])
    assert.throws(() => validate(changed));
});
