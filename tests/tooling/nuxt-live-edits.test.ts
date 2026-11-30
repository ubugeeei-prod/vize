import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { matchesGlob } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import {
  bindCohort,
  cohorts,
  verifySourceCompiles,
} from "../../tools/support/compat/nuxt/live-edits-hosts.ts";
import {
  readUserPluginCalls,
  userPluginCalls,
} from "../../tools/support/compat/nuxt/live-edits-production.ts";
import { root } from "./support/github-workflows.ts";

const fixtures = path.join(root, "tools/support/compat/nuxt/fixtures");
const workflow = parse(readAutomationPrograms(".github", "workflows", "08-nuxt3-module.yml")) as {
  on: { push: { paths: string[] } };
  jobs: Record<string, { steps: { name?: string; run?: string; "working-directory"?: string }[] }>;
};
const steps = workflow.jobs["nuxt3-module-build"].steps;

void test("every live-edit host is one whose exact dependencies the lane already locks", () => {
  assert.deepEqual(
    cohorts.map(({ id, vapor }) => [id, vapor]),
    [
      ["nuxt3", false],
      ["nuxt4", false],
      ["nuxt5", false],
      ["nuxt-vapor", true],
      ["vite-plus", true],
    ],
  );
  const campaign = steps.findIndex((step) => step.run?.includes("live-edits-build.ts"));
  assert.notEqual(campaign, -1);
  for (const cohort of cohorts) {
    const lock = JSON.parse(
      fs.readFileSync(path.join(fixtures, cohort.install, "package-lock.json"), "utf8"),
    ) as { packages: Record<string, { version: string }> };
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(cohort.versions).map((name) => [
          name,
          lock.packages[`node_modules/${name}`].version,
        ]),
      ),
      cohort.versions,
    );
    const install = steps.findIndex(
      (step) =>
        /^npm ci(?: --legacy-peer-deps)? --no-audit --no-fund\b/m.test(step.run ?? "") &&
        step["working-directory"] === `tools/support/compat/nuxt/fixtures/${cohort.install}`,
    );
    assert.ok(install >= 0 && install < campaign, `${cohort.install} is installed first`);
  }
});

void test("the lane reruns when any live-edit input changes", () => {
  const inputs = [
    "tools/support/compat/nuxt/live-edits-build.ts",
    "tools/support/compat/nuxt/live-edits-hosts.ts",
    "tools/support/compat/nuxt/live-edits-page.ts",
    "tools/support/compat/nuxt/live-edits-production.ts",
    "tools/support/compat/nuxt/live-edits-steps.ts",
    "tools/support/compat/nuxt/fixtures/live-edits/nuxt/app/components/LiveLeaf.vue",
  ];
  assert.deepEqual(
    inputs.filter((input) => {
      assert.ok(fs.existsSync(path.join(root, input)));
      return !workflow.on.push.paths.some((pattern) => matchesGlob(input, pattern));
    }),
    [],
  );
});

void test("an edited component must be compiled, as edited, by the bound source addon", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "live-edits-binding-"));
  try {
    const custody = {
      schema: "vize.nuxt.source-binding",
      version: 1,
      source: { head: "0".repeat(40) },
      profile: "dev",
      features: [],
      binary: { path: "/source.node", sha256: "a".repeat(64) },
      calls: "/unused",
      fixtures: [],
    };
    const { calls } = bindCohort(custody, directory);
    const event = { sha256: custody.binary.sha256, outcome: "return" };
    const events = [
      { ...event, kind: "load" },
      {
        ...event,
        kind: "call",
        entrypoint: "compileSfc",
        args: ["edited one", { filename: "/One.vue" }],
      },
      {
        ...event,
        kind: "call",
        entrypoint: "compileSfcBatchWithResults",
        args: [[{ path: "/Two.vue", source: "edited two" }], {}],
      },
    ];
    const write = (lines: unknown[]) =>
      fs.writeFileSync(calls, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
    const edited = [
      { file: "/One.vue", source: "edited one" },
      { file: "/Two.vue", source: "edited two" },
    ];
    write(events);
    assert.equal(verifySourceCompiles(calls, custody, edited), 3);
    write(events.slice(0, 2));
    assert.throws(
      () => verifySourceCompiles(calls, custody, edited),
      /the source compiler never compiled the edited Two\.vue/,
    );
    write([{ ...events[0], sha256: "b".repeat(64) }]);
    assert.throws(() => verifySourceCompiles(calls, custody, []));
    write([events[0], { ...events[1], outcome: "throw" }]);
    assert.throws(() => verifySourceCompiles(calls, custody, []), /the source compiler threw/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

void test("user plugin calls keep their order inside each environment", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "live-edits-calls-"));
  try {
    const [client, ssr] = [userPluginCalls(["client"]), userPluginCalls(["ssr"])];
    assert.deepEqual(client, [
      '["client","pre","authored"]',
      '["client","normal","compiled"]',
      '["client","post","compiled"]',
    ]);
    const write = (calls: string[]) =>
      fs.writeFileSync(path.join(directory, "plugin-calls.jsonl"), calls.join("\n") + "\n");
    write([ssr[0], client[0], ssr[1], client[1], client[2], ssr[2]]);
    assert.deepEqual(readUserPluginCalls(directory), userPluginCalls(["client", "ssr"]));
    write([client[1], client[0], client[2]]);
    assert.deepEqual(readUserPluginCalls(directory), [client[1], client[0], client[2]]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
