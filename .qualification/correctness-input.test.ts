import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { assertCorrectnessSelection, verifyCorrectnessInput } from "./verify-correctness-input.ts";
import { object, parseCampaignPlan, sha } from "./cache-campaign-schema.ts";

const supplier: unknown = JSON.parse(
  readFileSync(new URL("./correctness-supplier.json", import.meta.url), "utf8"),
);
object(supplier, "frozen source-correctness supplier");
const archive = Buffer.from("transport fixture bytes; not an actual correctness artifact");
const selection = { runId: "123", artifactId: 456, sha256: sha(archive) };
const run = {
  id: 123,
  head_sha: supplier.controller,
  name: supplier.runName,
  path: supplier.workflowPath,
  event: "workflow_dispatch",
  status: "completed",
  conclusion: "success",
};
const artifact = {
  id: 456,
  name: supplier.artifactName,
  digest: `sha256:${sha(archive)}`,
  expired: false,
  workflow_run: { id: 123, head_sha: supplier.controller },
};

test("correctness admission refuses a wrong controller run artifact digest or unsuccessful result", () => {
  assert.doesNotThrow(() =>
    assertCorrectnessSelection(run, artifact, selection, supplier, archive),
  );
  for (const changed of [
    { ...run, head_sha: "wrong" },
    { ...run, id: 124 },
    { ...run, conclusion: "failure" },
    { ...run, status: "in_progress" },
    { ...run, event: "pull_request" },
  ])
    assert.throws(() =>
      assertCorrectnessSelection(changed, artifact, selection, supplier, archive),
    );
  for (const changed of [
    { ...artifact, expired: true },
    { ...artifact, digest: "wrong" },
    { ...artifact, name: "other" },
    { ...artifact, workflow_run: { id: 999, head_sha: supplier.controller } },
  ])
    assert.throws(() => assertCorrectnessSelection(run, changed, selection, supplier, archive));
  assert.throws(() =>
    assertCorrectnessSelection(run, artifact, selection, supplier, Buffer.from("changed")),
  );
});

test("successful metadata alone cannot produce a correctness gate without actual retained source tests and ELF bytes", () => {
  const root = mkdtempSync(join(tmpdir(), "canon-correctness-admission-"));
  try {
    for (const [name, value] of [
      ["run.json", run],
      ["artifact.json", artifact],
      ["selection.json", selection],
    ] as const)
      writeFileSync(join(root, name), JSON.stringify(value));
    writeFileSync(join(root, "artifact.zip"), archive);
    const plan = parseCampaignPlan(
      JSON.parse(
        readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8"),
      ) as unknown,
    );
    assert.throws(() => verifyCorrectnessInput(root, plan), /ENOENT/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
