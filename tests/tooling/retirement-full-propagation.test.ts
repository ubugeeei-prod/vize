import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { productIntegrationPlanForEvent } from "../../tools/support/compat/github/plan-product-integrations.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const source = (file: string) => readFileSync(path.join(root, file), "utf8");
const predicate = "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'";
const fullPredicate = `${predicate} || inputs.retirement-full`;
const parts = "tools/config/pkl/parts/full-qualification/";
const workflows = "tools/config/pkl/workflows/checks/full-qualification.pkl";
const gates = {
  plain: [
    "branch-coverage",
    "build-js-packages",
    "editor-extensions",
    "editor-host-smoke",
    "full-js-original-project",
    "full-js-package-tests",
    "full-source-cli",
    "playground-test",
    "rust-clippy-portability",
    "rust-davinci-allocations",
    "rust-native-differential",
    "tooling-plan",
    "v1-supported-matrix",
  ],
  always: ["clippy-and-test", "test-js-packages", "test-scripts-gate"],
  uncancelled: ["full-rust-workspace", "test-scripts"],
  report: ["differential-acceptance", "full-rust-report"],
};

function condition(program: string): string {
  const match = /`if` = "\$\{\{ (.+?) \}\}"/.exec(program);
  assert.ok(match, "a full job must declare its qualification predicate");
  return match[1];
}

function evaluate(expression: string, event: string, full: boolean, cancelled: boolean): boolean {
  // This finite expression vocabulary also rejects a new unreviewed condition.
  const body = expression
    .replaceAll("github.event_name", JSON.stringify(event))
    .replaceAll("inputs.retirement-full", String(full))
    .replaceAll("always()", "true")
    .replaceAll("cancelled()", String(cancelled));
  assert.match(body, /^[a-z_'"()= !&|]+$/);
  const result: unknown = runInNewContext(body, {}, { timeout: 100 });
  assert.equal(typeof result, "boolean");
  return result === true;
}

function withDocsDiff(run: (cwd: string, base: string, head: string) => void) {
  const cwd = mkdtempSync(path.join(tmpdir(), "vize-retirement-full-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "--quiet");
    git("config", "user.name", "Integration planner test");
    git("config", "user.email", "test@example.invalid");
    writeFileSync(path.join(cwd, "README.md"), "before\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "fixture");
    const base = git("rev-parse", "HEAD");
    writeFileSync(path.join(cwd, "README.md"), "after\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "docs");
    run(cwd, base, git("rev-parse", "HEAD"));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("retirement full selects every integration while ordinary PR and queue docs stay unselected", () => {
  withDocsDiff((cwd, base, head) => {
    for (const event of ["pull_request", "merge_group", "push"]) {
      assert.deepEqual(Object.values(productIntegrationPlanForEvent(event, base, head, cwd)), [
        false,
        false,
        false,
      ]);
      assert.deepEqual(
        Object.values(productIntegrationPlanForEvent(event, base, head, cwd, false)),
        [false, false, false],
      );
      assert.deepEqual(
        Object.values(productIntegrationPlanForEvent(event, base, head, cwd, true)),
        [true, true, true],
      );
    }
  });
});

test("retirement full retains event refusal and rejects untyped override values", () => {
  assert.throws(() => productIntegrationPlanForEvent("unknown", "", "", root, true), /unsupported/);
  assert.throws(
    () =>
      productIntegrationPlanForEvent("merge_group", "", "", root, "false" as unknown as boolean),
    /boolean/,
  );
  for (const event of ["schedule", "workflow_dispatch"]) {
    assert.deepEqual(Object.values(productIntegrationPlanForEvent(event, "", "")), [
      true,
      true,
      true,
    ]);
  }
});

test("integration CLI accepts only an explicit typed retirement full argument", () => {
  withDocsDiff((cwd, base, head) => {
    const script = path.join(root, "tools/support/compat/github/plan-product-integrations.ts");
    const invoke = (options: string[]) =>
      spawnSync(process.execPath, [script, "merge_group", base, head, ...options], {
        cwd,
        encoding: "utf8",
        env: { ...process.env, GITHUB_OUTPUT: "" },
      });
    for (const options of [[], ["--retirement-full", "false"]]) {
      const result = invoke(options);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /nuxt=false/);
    }
    const full = invoke(["--retirement-full", "true"]);
    assert.equal(full.status, 0, full.stderr);
    assert.match(full.stdout, /nuxt=true/);
    for (const options of [
      ["--retirement-full"],
      ["--retirement-full", "yes"],
      ["--full", "true"],
      ["--retirement-full", "false", "extra"],
    ]) {
      const result = invoke(options);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /expected optional --retirement-full true\|false/);
      assert.equal(result.stdout, "");
    }
  });
});

test("all full callee predicates retain failure and cancellation semantics", () => {
  const wrappers = {
    plain: (body: string) => body,
    always: (body: string) => `always() && (${body})`,
    uncancelled: (body: string) => `!cancelled() && (${body})`,
    report: (body: string) => `always() && !cancelled() && (${body})`,
  };
  for (const [kind, names] of Object.entries(gates)) {
    for (const name of names) {
      const actual = condition(source(`${parts}${name}.pkl`));
      const expected = wrappers[kind as keyof typeof wrappers](fullPredicate);
      assert.equal(actual, expected, name);
      for (const event of [
        "pull_request",
        "merge_group",
        "push",
        "schedule",
        "workflow_dispatch",
      ]) {
        for (const cancelled of [false, true]) {
          assert.equal(
            evaluate(actual, event, false, cancelled),
            evaluate(wrappers[kind as keyof typeof wrappers](predicate), event, false, cancelled),
            `${name}: default ${event}/${cancelled}`,
          );
          assert.equal(
            evaluate(actual, event, true, cancelled),
            kind === "uncancelled" || kind === "report" ? !cancelled : true,
            `${name}: full ${event}/${cancelled}`,
          );
        }
      }
      assert.notEqual(
        evaluate(actual, "merge_group", true, false),
        evaluate(actual.replace(" || inputs.retirement-full", ""), "merge_group", true, false),
        `${name}: removing propagation must lose required coverage`,
      );
    }
  }
  assert.equal(condition(source(workflows)), fullPredicate);
  for (const file of ["full-rust-workspace", "full-rust-report"]) {
    const optional = source(`${parts}${file}.pkl`)
      .split("\n")
      .find((line) => line.includes("`if`") && line.includes("inputs.compare-rust-test-profile"));
    assert.ok(optional, file);
    assert.ok(
      optional.includes(
        "github.event_name == 'workflow_dispatch' && inputs.compare-rust-test-profile",
      ),
    );
    assert.ok(!optional.includes("retirement-full"));
  }
});

test("typed full input reaches only the full Nuxt and fresh SSR call chains", () => {
  const nuxt = "tools/ci/workflows/08-nuxt-vite-products/workflow.pkl";
  const styles = "tools/ci/workflows/08-nuxt-styles/workflow.pkl";
  for (const file of [workflows, nuxt, styles]) {
    assert.match(
      source(file),
      /`retirement-full`\s*\{\s*type = "boolean"\s*\["default"\] = false\s*\}/,
    );
  }
  assert.match(
    source(`${parts}nuxt-module-qualification.pkl`),
    /with \{\s*`retirement-full` = "\$\{\{ inputs.retirement-full \}\}"\s*`qualification-namespace` = "\$\{\{ inputs.retirement-full && '-retirement-full' \|\| '' \}\}"\s*\}/,
  );
  assert.match(
    source(nuxt),
    /`nuxt4-styles`\s*\{[^}]+uses = "\.\/\.github\/workflows\/08-nuxt-styles.yml"\s*with \{\s*`retirement-full` = "\$\{\{ inputs.retirement-full \}\}"\s*`qualification-namespace` = "\$\{\{ inputs.qualification-namespace \}\}"\s*\}/,
  );
  assert.match(source(styles), /RETIREMENT_FULL = "\$\{\{ inputs.retirement-full == true \}\}"/);
  assert.match(
    source("tools/ci/workflows/08-nuxt-styles/scripts/select-changed-product-inputs.sh.pkl"),
    /--retirement-full "\$RETIREMENT_FULL"/,
  );
  assert.match(
    source(`${parts}rust-native-differential.pkl`),
    /`workspace-already-tested` = "true"\s*`retirement-full` = "\$\{\{ inputs.retirement-full \}\}"/,
  );
  const ssr = source("tools/config/pkl/actions/test-rust-workspace-differential.pkl");
  assert.match(ssr, /`retirement-full`\s*\{[^}]+\["default"\] = "false"/);
  assert.match(ssr, /github.event_name != 'merge_group' \|\| inputs.retirement-full == 'true'/);
});
