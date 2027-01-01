import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { readAutomationPrograms } from "./support/automation-source.ts";
import { readGithubYamlFiles } from "./support/github-workflows.ts";

type Step = {
  uses?: string;
  if?: string;
  with?: Record<string, unknown>;
  "continue-on-error"?: boolean;
};
type Automation = { jobs?: Record<string, { steps?: Step[] }>; runs?: { steps?: Step[] } };

const restore = parse(
  readAutomationPrograms(".github", "actions", "restore-source-cli", "action.yml"),
) as {
  runs: {
    steps: {
      name?: string;
      run?: string;
      if?: string;
      "continue-on-error"?: boolean;
    }[];
  };
};

test("source CLI toolchain provisioning precedes bounded identity and cannot ignore failure", () => {
  const steps = restore.runs.steps;
  const setup = steps.findIndex((step) => step.run === "rustup toolchain install --no-self-update");
  const identity = steps.findIndex((step) => step.run?.includes("source-cli-artifact.ts restore"));
  assert.ok(setup >= 0 && setup < identity);
  assert.equal(steps[setup].if, undefined);
  assert.equal(steps[identity].if, undefined);
  for (const step of steps) assert.notEqual(step["continue-on-error"], true);

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-cli-toolchain-failure-"));
  try {
    const invoked = path.join(directory, "invoked");
    fs.writeFileSync(
      path.join(directory, "rustup"),
      '#!/bin/sh\nprintf "%s\\n" "$@" > "$TOOLCHAIN_PROBE_ARGS"\nprintf "installation refused\\n" >&2\nexit 37\n',
      { mode: 0o755 },
    );
    const result = spawnSync(
      "/bin/bash",
      ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", steps[setup].run!],
      {
        env: {
          ...process.env,
          PATH: `${directory}${path.delimiter}${process.env.PATH ?? ""}`,
          TOOLCHAIN_PROBE_ARGS: invoked,
        },
        encoding: "utf8",
        timeout: 5_000,
      },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, 37);
    assert.equal(result.stderr, "installation refused\n");
    assert.equal(fs.readFileSync(invoked, "utf8"), "toolchain\ninstall\n--no-self-update\n");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("every live source CLI restore caller physically checks out the pinned manifest", () => {
  const files = readGithubYamlFiles();
  const sources = new Map(files.map(({ relativePath, content }) => [relativePath, content]));
  function* expand(steps: Step[], route: string[] = []): Generator<Step> {
    for (const step of steps) {
      if (
        step.uses?.startsWith("./.github/actions/") &&
        step.uses !== "./.github/actions/restore-source-cli"
      ) {
        const action = step.uses.slice(2) + "/action.yml";
        assert.ok(!route.includes(action), "local action cycle");
        const source = sources.get(action);
        assert.ok(source, action);
        yield* expand((parse(source) as Automation).runs?.steps ?? [], [...route, action]);
      } else {
        yield step;
      }
    }
  }
  function checkedCallers(steps: Step[]): number {
    let checkout: Step | undefined;
    let count = 0;
    for (const step of expand(steps)) {
      if (/^(actions|useblacksmith)\/checkout@/u.test(step.uses ?? "")) checkout = step;
      if (step.uses !== "./.github/actions/restore-source-cli") continue;
      assert.ok(checkout, "checkout must precede restore");
      assert.equal(checkout.if, undefined);
      assert.notEqual(checkout["continue-on-error"], true);
      assert.equal(checkout.with?.path, undefined, "manifest must be in the workspace root");
      // The current finite closure uses full checkouts. A sparse adoption must
      // explicitly prove physical manifest hydration before this gate changes.
      assert.equal(
        checkout.with?.["sparse-checkout"],
        undefined,
        "full checkout must materialize rust-toolchain.toml",
      );
      count += 1;
    }
    return count;
  }
  const callers: string[] = [];
  for (const { relativePath, content } of files) {
    if (!relativePath.startsWith(".github/workflows/")) continue;
    const workflow = parse(content) as Automation;
    for (const [name, job] of Object.entries(workflow.jobs ?? {})) {
      const count = checkedCallers(job.steps ?? []);
      for (let index = 0; index < count; index += 1) callers.push(`${relativePath}:${name}`);
    }
  }
  assert.deepEqual(callers.sort(), [
    ".github/workflows/08-vite-plus.yml:consumers",
    ".github/workflows/08-vite-plus.yml:lint-consumers",
    ".github/workflows/08-vite-plus.yml:task-cache",
    ".github/workflows/full-qualification.yml:test-scripts",
    ".github/workflows/pr-source-checks.yml:affected-tooling",
  ]);
  assert.throws(
    () =>
      checkedCallers([
        {
          uses: "actions/checkout@controlled",
          with: { "sparse-checkout": ".github\ntools\ntests", "sparse-checkout-cone-mode": false },
        },
        { uses: "./.github/actions/restore-source-cli" },
      ]),
    /full checkout must materialize rust-toolchain.toml/,
  );
  assert.throws(
    () => checkedCallers([{ uses: "./.github/actions/restore-source-cli" }]),
    /checkout must precede restore/,
  );
});
