import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import {
  aggregateCheckNeedsResults,
  aggregateNeedsResults,
} from "../../tools/support/compat/github/require-needs-success.ts";
import { readRepoFile, root } from "./support/github-workflows.ts";

type Step = {
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  "working-directory"?: string;
  "continue-on-error"?: boolean;
  with?: { path?: string };
};
const workflow = parse(readAutomationPrograms(".github", "workflows", "08-nuxt3-module.yml")) as {
  on: Record<string, { paths?: string[] }>;
  jobs: Record<string, { if?: string; "continue-on-error"?: boolean; steps: Step[] }>;
};
const job = workflow.jobs["nuxt3-module-build"];
const steps = job.steps;

function runsOn(step: Step, event: string) {
  if (!step.if || step.if === "always()") return true;
  const condition = step.if.match(/^\$\{\{ github\.event_name (==|!=) 'pull_request' \}\}$/);
  assert.ok(condition, `unrecognized Nuxt event condition: ${step.if}`);
  return condition[1] === "==" ? event === "pull_request" : event !== "pull_request";
}

const campaigns = (event: string, source: Step[] = steps) =>
  source
    .filter((step) => runsOn(step, event))
    .flatMap((step) => step.run?.match(/compat\/nuxt\/([\w-]+-build\.(?:mjs|ts))/)?.[1] ?? []);

test("main and merge candidates retain source-built Nuxt 3 SSR, hydration and navigation", () => {
  // Off the PR tier: merge candidates call it and main runs it per commit.
  assert.equal(workflow.on.pull_request, undefined);
  assert.ok(workflow.on.push.paths?.includes("crates/**"));
  assert.ok(workflow.on.push.paths?.includes("davinci/**"));
  assert.ok(workflow.on.push.paths?.includes("npm/framework/nuxt/**"));
  assert.equal(job.if, undefined);
  assert.notEqual(job["continue-on-error"], true);
  for (const campaign of [
    "nuxt3-module-build.ts",
    "nuxt5-runtime-build.ts",
    "nuxt5-dev-runtime-build.ts",
  ])
    for (const event of ["merge_group", "push"])
      assert.ok(campaigns(event).includes(campaign), `${event}: ${campaign}`);
  const native = steps.findIndex(
    (step) => step.name === "Build and capture the actual source native compiler",
  );
  const core = steps.findIndex((step) => step.run?.includes("nuxt3-module-build.ts"));
  assert.ok(native >= 0 && core > native);
  assert.match(steps[native].run ?? "", /--no-cache --filter '\.\/npm\/native' build:debug/);
  for (const step of [steps[native], steps[core]]) {
    assert.equal(step.if, undefined);
    assert.notEqual(step["continue-on-error"], true);
  }
  const upload = steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(upload?.if, "always()");
  assert.ok(upload?.with?.path?.includes("${{ runner.temp }}/nuxt3-module-proof"));
});

test("merge, main and manual runs retain every extended campaign and source receipt", () => {
  assert.ok(Object.hasOwn(workflow.on, "workflow_call"));
  assert.equal(Object.hasOwn(workflow.on, "merge_group"), false, "one required reusable execution");
  const source = parse(readAutomationPrograms(".github", "workflows", "pr-source-checks.yml"));
  const check = parse(readAutomationPrograms(".github", "workflows", "check.yml"));
  assert.deepEqual(source.jobs["nuxt-module-qualification"], {
    name: "Nuxt and Vite release products",
    if: "${{ github.event_name == 'merge_group' }}",
    uses: "./.github/workflows/08-nuxt-vite-products.yml",
  });
  const condition = source.jobs["nuxt-module-qualification"].if.slice(3, -2);
  for (const event of [
    "pull_request",
    "merge_group",
    "push",
    "workflow_dispatch",
    "schedule",
    "unknown",
  ])
    assert.equal(
      runInNewContext(condition, { github: { event_name: event } }),
      event === "merge_group",
      event,
    );
  assert.ok(source.jobs["source-report"].needs.includes("nuxt-module-qualification"));
  assert.ok(check.jobs["test-report"].needs.includes("pr-source-checks"));
  for (const event of ["merge_group", "push", "workflow_dispatch"]) {
    if (event !== "merge_group") assert.ok(Object.hasOwn(workflow.on, event));
    assert.deepEqual(campaigns(event), [
      "nuxt3-module-build.ts",
      "prefetch-manifest-build.mjs",
      "lint-config-build.ts",
      "compiler-defaults-build.ts",
      "relative-glob-build.ts",
      "javascript-workspace-build.ts",
      "nuxt5-runtime-build.ts",
      "nuxt5-dev-runtime-build.ts",
      "live-edits-build.ts",
    ]);
    for (const step of steps.filter((item) => item.run?.includes("compat/nuxt/"))) {
      assert.notEqual(step["continue-on-error"], true);
      if (
        step.run?.match(
          /(?:lint-config|compiler-defaults|relative-glob|javascript-workspace|live-edits)-build/,
        )
      ) {
        assert.ok(
          step.run.includes('"$RUNNER_TEMP/nuxt3-module-proof/source-native/custody.json"'),
        );
      }
    }
  }
});

test("the required integration product edge closes every supported Nuxt and Vite host", () => {
  const products = parse(readRepoFile(".github", "workflows", "08-nuxt-vite-products.yml")) as {
    on: Record<string, unknown>;
    jobs: Record<string, { name?: string; uses?: string }>;
  };
  assert.ok(Object.hasOwn(products.on, "workflow_call"));
  assert.deepEqual(products.on.workflow_call, {
    inputs: {
      "qualification-namespace": { type: "string", default: "" },
      "retirement-full": { type: "boolean", default: false },
    },
  });
  assert.deepEqual(products.jobs, {
    "nuxt2-webpack": {
      name: "Nuxt 2 webpack product",
      uses: "./.github/workflows/08-nuxt2-module.yml",
      with: { "qualification-namespace": "${{ inputs.qualification-namespace }}" },
    },
    "nuxt2-bridge": {
      name: "Nuxt 2 Bridge webpack and Vite products",
      uses: "./.github/workflows/08-nuxt2-bridge.yml",
      with: { "qualification-namespace": "${{ inputs.qualification-namespace }}" },
    },
    "nuxt-modern-vite": {
      name: "Nuxt 3, 4 and 5 Vite products",
      uses: "./.github/workflows/08-nuxt3-module.yml",
      with: { "qualification-namespace": "${{ inputs.qualification-namespace }}" },
    },
    "nuxt4-styles": {
      name: "Nuxt 4 style products",
      uses: "./.github/workflows/08-nuxt-styles.yml",
      with: {
        "retirement-full": "${{ inputs.retirement-full }}",
        "qualification-namespace": "${{ inputs.qualification-namespace }}",
      },
    },
    "vite-plus-types": {
      name: "Vite and Vite+ public types",
      uses: "./.github/workflows/08-vite-plus-types.yml",
      with: { "qualification-namespace": "${{ inputs.qualification-namespace }}" },
    },
  });
  for (const job of Object.values(products.jobs)) {
    assert.ok(job.uses);
    const child = parse(readRepoFile(...job.uses!.replace("./", "").split("/"))) as {
      on: Record<string, unknown>;
    };
    assert.ok(Object.hasOwn(child.on, "workflow_call"), job.uses);
    assert.equal(
      Object.hasOwn(child.on, "merge_group"),
      false,
      `${job.uses} must have one merge-queue owner`,
    );
  }

  const full = parse(readAutomationPrograms(".github", "workflows", "full-qualification.yml"));
  assert.deepEqual(full.jobs["nuxt-module-qualification"], {
    name: "Nuxt and Vite release products",
    uses: "./.github/workflows/08-nuxt-vite-products.yml",
    with: {
      "retirement-full": "${{ inputs.retirement-full }}",
      "qualification-namespace": "${{ inputs.retirement-full && '-retirement-full' || '' }}",
    },
  });
});

test("closed Nuxt campaign inventory rejects missing original or new runtime lanes", () => {
  for (const event of ["pull_request", "merge_group", "push", "workflow_dispatch"]) {
    const expected =
      event === "pull_request"
        ? ["nuxt3-module-build.ts", "nuxt5-runtime-build.ts", "nuxt5-dev-runtime-build.ts"]
        : [
            "nuxt3-module-build.ts",
            "prefetch-manifest-build.mjs",
            "lint-config-build.ts",
            "compiler-defaults-build.ts",
            "relative-glob-build.ts",
            "javascript-workspace-build.ts",
            "nuxt5-runtime-build.ts",
            "nuxt5-dev-runtime-build.ts",
            "live-edits-build.ts",
          ];
    assert.deepEqual(campaigns(event), expected);
    for (const missing of expected) {
      const without = steps.filter((entry) => !entry.run?.includes(missing));
      assert.throws(() => assert.deepEqual(campaigns(event, without), expected));
    }
  }
});

test("failed, cancelled, missing and skipped Nuxt queue results cannot pass the required report", () => {
  const needs = (result: string) => ({
    "nuxt-module-qualification": { result },
  });
  for (const result of ["success", "failure", "cancelled", "skipped", "unknown"]) {
    const expected = result === "success" ? 0 : 1;
    const source = aggregateCheckNeedsResults(needs(result), "merge_group");
    assert.equal(source.exitCode, expected, result);
    assert.equal(
      aggregateNeedsResults({
        "pr-source-checks": { result: source.exitCode === 0 ? "success" : "failure" },
      }).exitCode,
      expected,
    );
  }
  assert.throws(
    () => aggregateCheckNeedsResults({}, "merge_group"),
    /missing nuxt-module-qualification/,
  );
  assert.throws(
    () =>
      aggregateCheckNeedsResults(
        { ...needs("success"), "nuxt-module-qualification": {} },
        "merge_group",
      ),
    /nuxt-module-qualification reported no result/,
  );
  assert.equal(aggregateCheckNeedsResults(needs("skipped"), "pull_request").exitCode, 0);
  for (const result of ["failure", "cancelled"])
    assert.equal(aggregateCheckNeedsResults(needs(result), "pull_request").exitCode, 1);

  for (const [rows, expected] of [
    [needs("success"), 0],
    [needs("failure"), 1],
    [needs("cancelled"), 1],
    [needs("skipped"), 1],
    [{}, 1],
  ] as const) {
    const run = spawnSync(
      process.execPath,
      ["tools/support/compat/github/require-needs-success.ts", "--check"],
      {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, GITHUB_EVENT_NAME: "merge_group", NEEDS_JSON: JSON.stringify(rows) },
      },
    );
    assert.equal(run.error, undefined);
    assert.equal(run.status, expected, run.stdout + run.stderr);
  }
});

test("PR browser setup avoids the extended CLI and fixture prerequisites", () => {
  const browser = steps.filter(
    (step) => runsOn(step, "pull_request") && step.run?.includes("playwright install"),
  );
  assert.equal(browser.length, 1);
  assert.equal(browser[0]["working-directory"], "tests");
  assert.equal(browser[0].run, "vize-ci-apt-retry vp exec playwright install --with-deps chromium");
  assert.notEqual(browser[0]["continue-on-error"], true);
  const prerequisites = steps.filter(
    (step) =>
      step.run?.includes("cargo build --profile ci -p vize") ||
      step.run?.includes("tests/differential/build-receipt.ts") ||
      [
        "tests/_fixtures/_projects/nuxt-critical-css-build",
        "tools/support/compat/nuxt/fixtures/vite-relative-glob",
      ].includes(step["working-directory"] ?? ""),
  );
  assert.equal(prerequisites.length, 4);
  for (const step of prerequisites) {
    assert.equal(runsOn(step, "pull_request"), false, step.name);
    for (const event of ["merge_group", "push", "workflow_dispatch"]) {
      assert.equal(runsOn(step, event), true, step.name);
    }
  }
});
