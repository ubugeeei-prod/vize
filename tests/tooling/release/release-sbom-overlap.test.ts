import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { parse } from "yaml";

type Job = {
  needs?: string | string[];
  if?: string;
  environment?: string;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  steps?: { uses?: string; with?: Record<string, unknown> }[];
};
type Result = "success" | "failure" | "skipped" | "cancelled" | "in_progress";
const { jobs } = parse(
  readFileSync(new URL("../../../.github/workflows/release.yml", import.meta.url), "utf8"),
) as { jobs: Record<string, Job> };
const dependencies = (id: string) => [jobs[id]!.needs ?? []].flat();

function ready(id: string, results: Record<string, Result> = {}, resume = ""): boolean {
  const needs = Object.fromEntries(
    dependencies(id).map((dependency) => [
      dependency,
      { result: results[dependency] ?? "success" },
    ]),
  );
  if (Object.values(needs).some(({ result }) => result === "in_progress")) return false;
  const condition = jobs[id]!.if ?? "success()";
  const succeeded = Object.values(needs).every(({ result }) => result === "success");
  if (!/\b(always|success|failure|cancelled)\(\)/u.test(condition) && !succeeded) return false;
  const expression = condition
    .replace(/^\$\{\{\s*|\s*\}\}$/gu, "")
    .replaceAll("always()", "true")
    .replaceAll("success()", String(succeeded))
    .replace(/needs\.([a-z-]+)\./gu, (_, key: string) => `needs["${key}"].`);
  return Boolean(
    compileFunction("return (" + expression + ");", ["needs", "inputs"])(needs, {
      npm_resume_run: resume,
    }),
  );
}

function ancestors(id: string, seen = new Set<string>()): Set<string> {
  for (const dependency of dependencies(id)) {
    if (seen.has(dependency)) continue;
    seen.add(dependency);
    ancestors(dependency, seen);
  }
  return seen;
}

test("SBOM scanning overlaps npm publication after all immutable artifacts and admission", () => {
  const upstream = ancestors("release-sbom");
  assert.ok(!upstream.has("publish-npm"), "no indirect serialization behind npm");
  for (const producer of [
    "build-cli",
    "build-native",
    "build-editor-extensions",
    "build-editor-platforms",
    "dependency-audit",
    "smoke",
    "smoke-glibc-floor",
    "smoke-editor-artifacts",
    "tag",
    "publication-quota",
  ])
    assert.ok(upstream.has(producer), producer + " must finish before the scan");
  assert.equal(ready("release-sbom", { "publish-npm": "in_progress" }), true);
  assert.equal(ready("release-sbom", { "publish-npm": "failure" }), true);
  assert.equal(ready("release-sbom", { "publication-quota": "in_progress" }), false);
});

test("GitHub publication still waits for successful npm publication and complete SBOMs", () => {
  assert.ok(dependencies("github-release").includes("publish-npm"));
  assert.ok(dependencies("github-release").includes("release-sbom"));
  assert.ok(dependencies("github-release").includes("github-release-draft"));
  assert.ok(!dependencies("github-release-draft").includes("publish-npm"));
  for (const resume of ["", "47141774945"]) {
    assert.equal(ready("github-release", {}, resume), true);
    for (const dependency of [
      "publish-npm",
      "github-release-draft",
      "release-sbom",
      "publication-quota",
      "version",
    ])
      for (const result of ["in_progress", "failure", "skipped", "cancelled"] as const)
        assert.equal(ready("github-release", { [dependency]: result }, resume), false);
  }
});

test("SBOM admission fails closed for failed candidates and only resumes with an explicit run", () => {
  for (const resume of ["", "47141774945"]) {
    for (const dependency of ["version", "publication-quota"])
      for (const result of ["failure", "skipped", "cancelled"] as const)
        assert.equal(ready("release-sbom", { [dependency]: result }, resume), false);
  }
  assert.equal(ready("release-sbom", { tag: "failure" }), false);
  assert.equal(ready("release-sbom", { tag: "skipped" }), false);
  assert.equal(ready("release-sbom", { tag: "skipped" }, "47141774945"), true);
  assert.equal(ready("github-release", { tag: "failure" }), false);
  assert.equal(ready("github-release", { tag: "skipped" }, "47141774945"), true);
});

test("the parallel scan is read-only and consumes the immutable tag and original run artifacts", () => {
  const scan = jobs["release-sbom"]!;
  assert.deepEqual(scan.permissions, { actions: "read", contents: "read" });
  assert.equal(scan.environment, undefined);
  assert.equal(scan.env?.RELEASE_SHA, "${{ needs.version.outputs.sha }}");
  const checkout = scan.steps!.find((step) => step.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout?.with?.ref, "${{ needs.version.outputs.tag }}");
  const restores = scan.steps!.filter((step) =>
    step.uses?.startsWith("actions/download-artifact@"),
  );
  assert.equal(restores.length, 6);
  for (const artifact of ["cli-*", "editor-extensions", "editor-extension-platform-*"]) {
    const pair = restores.filter((step) =>
      [step.with?.name, step.with?.pattern].includes(artifact),
    );
    assert.equal(pair.length, 2);
    assert.equal(pair.filter((step) => step.with?.["run-id"] === undefined).length, 1);
    assert.equal(
      pair.filter((step) => step.with?.["run-id"] === "${{ inputs.npm_resume_run }}").length,
      1,
    );
  }
});
