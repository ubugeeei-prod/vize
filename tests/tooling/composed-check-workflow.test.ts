import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const root = new URL("../../", import.meta.url);
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const body = readFileSync(
  new URL("./fixtures/composed-report-producers.json", import.meta.url),
  "utf8",
);
const ledger = JSON.parse(body);
const workflow = (name: string) =>
  parse(readFileSync(new URL(".github/workflows/" + name, root), "utf8"));

test("report consolidation retains every complete producer and workflow input contract", () => {
  assert.equal(
    createHash("sha256").update(body).digest("hex"),
    "0c51a0d07faf56efc20afce6fca78811f75cc3532f95a88006bfa4c347acf6c3",
  );
  for (const [name, snapshot] of Object.entries(ledger.workflows) as Array<
    [
      string,
      { retired: string; header: Record<string, unknown>; producers: Record<string, string> },
    ]
  >) {
    const { jobs, ...header } = workflow(name);
    assert.equal(Object.hasOwn(jobs, snapshot.retired), false, snapshot.retired);
    assert.deepEqual(Object.keys(jobs).sort(), Object.keys(snapshot.producers).sort(), name);
    for (const [id, digest] of Object.entries(snapshot.producers))
      assert.equal(hash(jobs[id]), digest, `${name}/${id}`);
    const currentCall = header.on.workflow_call;
    assert.ok(currentCall.outputs);
    delete currentCall.outputs;
    if ((snapshot.header.on as { workflow_call?: unknown }).workflow_call === null) {
      assert.deepEqual(currentCall, {});
      header.on.workflow_call = null;
    }
    assert.deepEqual(header, snapshot.header, name);
  }
  const check = workflow("check.yml");
  assert.deepEqual(
    Object.keys(check.jobs)
      .filter((job) => job !== "test-report")
      .sort(),
    Object.keys(ledger.checkJobs).sort(),
  );
  for (const [id, digest] of Object.entries(ledger.checkJobs))
    assert.equal(hash(check.jobs[id]), digest, id);
});

test("the final report retains its required context, dependencies and complete advisory recipe", () => {
  const report = structuredClone(workflow("check.yml").jobs["test-report"]);
  const before = ledger.testReport;
  assert.equal(report.steps[2].run, "node tools/support/compat/github/composed-check-report.ts");
  assert.deepEqual(report.steps[2].env, before.steps[2].env);
  const key = "/tools/support/compat/github/require-needs-success.ts\n";
  const extra = [
    "composed-check-report.ts",
    "composed-check-packet.ts",
    "require-rust-tier.ts",
    "canonical-corpus-selection.mjs",
    "plan-source-checks.ts",
  ]
    .map((file) => "/tools/support/compat/github/" + file + "\n")
    .join("");
  assert.equal(
    report.steps[0].with["sparse-checkout"],
    before.steps[0].with["sparse-checkout"].replace(key, key + extra),
  );
  // Authenticate both sole replacements before the complete historical check.
  report.steps[0].with["sparse-checkout"] = before.steps[0].with["sparse-checkout"];
  report.steps[2].run = before.steps[2].run;
  assert.deepEqual(report, before);
});
