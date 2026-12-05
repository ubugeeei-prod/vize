import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import path from "node:path";
import { parse } from "yaml";
import { readRepoFile, root } from "../support/github-workflows.ts";

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  "continue-on-error"?: boolean;
  with?: Record<string, unknown>;
}
interface Job {
  needs?: string | string[];
  if?: string;
  uses?: string;
  with?: Record<string, unknown>;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  steps: Step[];
}
const audit = parse(readRepoFile(".github", "workflows", "11-dependency-audit.yml")) as {
  permissions: Record<string, string>;
  on: Record<string, { inputs?: Record<string, unknown> }>;
  jobs: Record<string, Job>;
};
const release = parse(readRepoFile(".github", "workflows", "release.yml")) as {
  jobs: Record<string, Job>;
};
const job = audit.jobs.audit!;

test("the release audit checks the exact candidate, including resumed publication", () => {
  const caller = release.jobs["dependency-audit"]!;
  assert.equal(caller.needs, "version");
  assert.equal(caller.uses, "./.github/workflows/11-dependency-audit.yml");
  assert.deepEqual(caller.with, { source: "${{ needs.version.outputs.sha }}" });
  assert.deepEqual(caller.permissions, { contents: "read" });
  assert.equal(caller.if, "${{ needs.version.outputs.sha != '' }}");
  for (const event of ["workflow_call", "workflow_dispatch"]) {
    const source = audit.on[event]!.inputs!.source as { required: boolean; type: string };
    assert.equal(source.required, true);
    assert.equal(source.type, "string");
  }
  assert.equal(
    job.env?.AUDIT_SOURCE_SHA,
    "${{ inputs.source || github.event.pull_request.head.sha }}",
  );
  const checkout = job.steps.find((step) => step.with?.ref === "${{ env.AUDIT_SOURCE_SHA }}")!;
  assert.deepEqual(checkout.with, {
    ref: "${{ env.AUDIT_SOURCE_SHA }}",
    "persist-credentials": false,
  });
});

test("audit source validation rejects moving refs and checkout mismatches", () => {
  const validation = job.steps.findIndex((step) => step.run?.endsWith('audit-source.ts" validate'));
  const checkout = job.steps.findIndex((step) => step.with?.ref === "${{ env.AUDIT_SOURCE_SHA }}");
  const verification = job.steps.findIndex((step) => step.run?.endsWith('audit-source.ts" verify'));
  const runtime = job.steps.findIndex((step) => step.uses?.startsWith("actions/setup-node@"));
  assert.ok(
    runtime >= 0 && validation > runtime && checkout > validation && verification > checkout,
  );
  assert.deepEqual(job.steps[runtime]!.with, {
    "node-version": "24.14.0",
    "package-manager-cache": false,
  });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  function status(mode: string, source: string): number | null {
    return spawnSync(
      process.execPath,
      [path.join(root, "tools/ci/workflows/11-dependency-audit/scripts/audit-source.ts"), mode],
      {
        cwd: root,
        env: { ...process.env, AUDIT_SOURCE_SHA: source },
        stdio: "pipe",
      },
    ).status;
  }
  assert.equal(status("validate", head), 0);
  assert.equal(status("verify", head), 0);
  for (const invalid of ["", "main", "v0.1.0", head.slice(0, 12), head.toUpperCase(), `${head}\n`])
    assert.notEqual(status("validate", invalid), 0, JSON.stringify(invalid));
  assert.notEqual(status("verify", "0".repeat(40)), 0);
});

test("both audits run unconditionally without publication permissions or ignored failures", () => {
  assert.deepEqual(audit.permissions, { contents: "read" });
  assert.equal(job.permissions, undefined);
  const commands = job.steps.map((step) => step.run);
  const install = commands.indexOf("vp install --frozen-lockfile --prefer-offline");
  const npm = commands.indexOf("node tools/ci/commands/npm-audit-retry.ts");
  const cargo = commands.indexOf("cargo audit --deny warnings");
  assert.ok(install > 0 && npm > install && cargo > npm);
  const setup = job.steps.find((step) => step.uses?.startsWith("voidzero-dev/setup-vp@"))!;
  assert.equal(setup.with?.["cache-save"], false);
  assert.equal(setup.with?.["run-install"], false);
  for (const step of job.steps) {
    assert.equal(step.if, undefined);
    assert.equal(step["continue-on-error"], undefined);
    if (step.uses && step.uses !== "./.vize-workflow-tools/.github/actions/stage-workflow-scripts")
      assert.match(step.uses, /@[0-9a-f]{40}$/);
  }
  assert.equal(job.steps[0]!.with?.ref, "${{ github.workflow_sha }}");
});

function mayAdmit(auditResult: string, resume: string, tagResult = "success"): boolean {
  const barrier = release.jobs["publication-quota"]!;
  const expression = barrier
    .if!.replace(/^\$\{\{\s*|\s*\}\}$/g, "")
    .replaceAll("always()", "true")
    .replace(/needs\.([a-z-]+)\./g, (_, key: string) => `needs["${key}"].`);
  return Boolean(
    compileFunction(`return (${expression});`, ["needs", "inputs"])(
      {
        version: { result: "success" },
        tag: { result: tagResult },
        "dependency-audit": { result: auditResult },
      },
      { npm_resume_run: resume },
    ),
  );
}

test("failed, cancelled, skipped or missing audit evidence blocks normal and resumed publication", () => {
  const tag = release.jobs.tag!;
  assert.ok([tag.needs ?? []].flat().includes("dependency-audit"));
  assert.equal(tag.if, undefined, "tag retains the default successful-needs gate");
  assert.ok([release.jobs["publication-quota"]!.needs ?? []].flat().includes("dependency-audit"));
  assert.equal(mayAdmit("success", ""), true);
  assert.equal(mayAdmit("success", "42", "skipped"), true);
  assert.equal(mayAdmit("success", "", "failure"), false);
  for (const state of ["failure", "cancelled", "skipped", ""]) {
    assert.equal(mayAdmit(state, ""), false, `normal/${state}`);
    assert.equal(mayAdmit(state, "42", "skipped"), false, `resume/${state}`);
  }
});
