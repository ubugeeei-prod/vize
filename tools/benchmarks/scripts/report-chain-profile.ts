import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";

const frozen = "a0417ae69c15f1f849a45954c074d1e188535070";
const stages = ["rust-source", "rust-products", "source", "outer", "composed"];
const providers = ["require-rust-tier.ts", "require-needs-success.ts", "canonical-corpus-selection.mjs", "composed-check-report.ts", "composed-check-packet.ts"];
const jobIds = { "rust-source": "legacy-rust-source-report", "rust-products": "legacy-rust-product-report", source: "legacy-source-report", outer: "legacy-test-report", composed: "composed-test-report" };
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const mode = process.argv[2];
if (mode === "compare") {
  const home = process.argv[3];
  const observations = readdirSync(home).map((name) => JSON.parse(readFileSync(join(home, name, "report-chain-observation.json"), "utf8")));
  assert.equal(observations.length, 15);
  const first = observations[0];
  for (const row of observations) {
    assert.equal(row.source, frozen);
    assert.equal(row.node, "v24.14.0");
    assert.equal(row.status, 0);
    assert.equal(row.stderr, "");
    assert.deepEqual(row.providerSha256, first.providerSha256);
  }
  const rawJobs: { id: number; name: string; conclusion: string; started_at: string; completed_at: string }[] = [];
  for (let page = 1; ; page++) {
    const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}/jobs?per_page=100&page=${page}`, { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" } });
    assert.equal(response.ok, true, `jobs API ${response.status}`);
    const result = await response.json() as { total_count: number; jobs: typeof rawJobs };
    rawJobs.push(...result.jobs);
    if (rawJobs.length >= result.total_count) break;
  }
  const samples = [];
  for (let repetition = 1; repetition <= 3; repetition++) {
    const rows = observations.filter((row) => row.repetition === String(repetition));
    assert.deepEqual(rows.map((row) => row.stage).sort(), [...stages].sort());
    const source = rows.find((row) => row.stage === "rust-source");
    const products = rows.find((row) => row.stage === "rust-products");
    const canonical = rows.find((row) => row.stage === "source");
    const outer = rows.find((row) => row.stage === "outer");
    const composed = rows.find((row) => row.stage === "composed");
    const expected = [["Rust source", source], ["Rust products", products], ["Source products", canonical], ["Check", outer]].map(([label, row]) => `${label}:\n${row.stdout.slice(0, -1)}`).join("\n") + "\n";
    assert.equal(composed.stdout, expected);
    const prefix = `sample-${repetition} / `;
    const lookup = (id: string) => {
      const matches = rawJobs.filter((job) => job.name === prefix + id);
      assert.equal(matches.length, 1, prefix + id);
      assert.equal(matches[0].conclusion, "success");
      return matches[0];
    };
    const producer = lookup("producer");
    const actual = Object.fromEntries(Object.entries(jobIds).map(([stage, id]) => [stage, lookup(id)]));
    const base = Date.parse(producer.completed_at);
    const legacyMs = Date.parse(actual.outer.completed_at) - base;
    const composedMs = Date.parse(actual.composed.completed_at) - base;
    assert.ok(legacyMs > 0 && composedMs > 0);
    samples.push({ repetition, legacyMs, composedMs, savedMs: legacyMs - composedMs, producer, reports: actual });
  }
  writeFileSync("report-chain-jobs.json", JSON.stringify(rawJobs, null, 2) + "\n");
  writeFileSync("report-chain-summary.json", JSON.stringify({ source: frozen, driver: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, samples, providerSha256: first.providerSha256 }, null, 2) + "\n");
  const median = (key: "legacyMs" | "composedMs") => samples.map((row) => row[key]).sort((a, b) => a - b)[1];
  const lines = ["# Same-source report-chain qualification", "", "Each pair starts after one shared mock producer completion. All original gate programs and the composed entrypoint run at the same immutable source and Node pin. This isolates report gating; it is not whole-Check latency or a product workload benchmark.", "", "| Sample | Original report chain (s) | Composed report (s) | Saved (s) |", "| --- | ---: | ---: | ---: |", ...samples.map((row) => `| ${row.repetition} | ${row.legacyMs / 1000} | ${row.composedMs / 1000} | ${row.savedMs / 1000} |`), "", `Median: ${median("legacyMs") / 1000}s → ${median("composedMs") / 1000}s. All three composed CLI packets exactly equal the corresponding four original gate packets, with identical provider hashes.`];
  writeFileSync("report-chain-summary.md", lines.join("\n") + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  console.log(lines.join("\n"));
  assert.ok(samples.every((row) => row.composedMs < row.legacyMs), "each measured report chain must improve");
} else {
  assert.ok(stages.includes(mode));
  const required = (name: string) => { const value = process.env[name]; assert.ok(["success", "failure", "cancelled", "skipped"].includes(value ?? ""), name); return value!; };
  const fields: Record<string, string> = {
    "pr-source-plan-result": "success", "pr-rust-source-result": "success", "pr-rust-products-result": "success", "pr-js-packages-result": "success", "pr-native-runtime-result": "success", "pr-playground-test-result": "success", "nuxt-module-qualification-result": "skipped", "canonical-corpus-result": "skipped", "ci-selection-tests-result": "success", "wasm-release-check-result": "success", "affected-tooling-report-result": "success", "canonical-corpus-required": "false", "rust-source-run": "true", "rust-source-build": "success", "rust-source-differential": "skipped", "rust-products-run": "true", "rust-products-cohort": "success", "rust-products-features": "skipped", "rust-products-features-required": "false",
  };
  const outer: Record<string, { result: string; outputs?: Record<string, string> }> = Object.fromEntries(["iteration-plan", "fmt-rust", "check-js", "security-audit", "node-engine-compat", "check-vize-apps", "pr-source-checks", "instruction-counts", "level-dependency-direction"].map((job) => [job, { result: "success" }]));
  let program: string;
  let args: string[];
  let needs: unknown;
  if (mode === "rust-source") {
    program = "require-rust-tier.ts"; args = ["--source"];
    needs = { "pr-rust-build": { result: required("LEAF_RESULT") }, "merge-rust-differential": { result: "skipped" } };
  } else if (mode === "rust-products") {
    program = "require-rust-tier.ts"; args = ["--products"];
    needs = { "pr-rust-shard": { result: required("LEAF_RESULT") }, "rust-feature-tests": { result: "skipped" } };
  } else if (mode === "source") {
    program = "canonical-corpus-selection.mjs"; args = ["--check"];
    const source: Record<string, { result: string; outputs?: Record<string, string> }> = Object.fromEntries(["pr-source-plan", "pr-rust-source", "pr-rust-products", "pr-js-packages", "pr-native-runtime", "pr-playground-test", "nuxt-module-qualification", "canonical-corpus", "ci-selection-tests", "wasm-release-check", "affected-tooling-report"].map((job) => [job, { result: fields[job + "-result"] }]));
    source["pr-source-plan"].outputs = { "canonical-corpus": "false" };
    source["pr-rust-source"].result = required("RUST_SOURCE_RESULT");
    source["pr-rust-products"].result = required("RUST_PRODUCT_RESULT");
    needs = source;
  } else if (mode === "outer") {
    program = "require-needs-success.ts"; args = ["--check-report"];
    outer["pr-source-checks"].result = required("SOURCE_REPORT_RESULT"); needs = outer;
  } else {
    program = "composed-check-report.ts"; args = [];
    const leaf = required("LEAF_RESULT");
    fields["rust-source-build"] = leaf; fields["rust-products-cohort"] = leaf;
    outer["pr-source-checks"] = { result: leaf, outputs: fields }; needs = outer;
  }
  const path = "tools/support/compat/github/" + program;
  const result = spawnSync(process.execPath, [path, ...args], { encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: "pull_request", RUN_RUST: "true", FEATURE_TESTS: "false", NEEDS_JSON: JSON.stringify(needs) } });
  assert.equal(result.error, undefined);
  const observed = { source: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), driver: process.env.GITHUB_SHA, node: process.version, repetition: process.env.REPETITION, stage: mode, mockLeafPacket: true, needs, status: result.status, stdout: result.stdout, stderr: result.stderr, providerSha256: Object.fromEntries(providers.map((file) => [file, hash(readFileSync("tools/support/compat/github/" + file))])) };
  writeFileSync("report-chain-observation.json", JSON.stringify(observed, null, 2) + "\n");
  assert.equal(observed.source, frozen);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stderr, "");
  console.log(JSON.stringify({ stage: mode, repetition: process.env.REPETITION, source: observed.source, node: observed.node, status: result.status }));
}
