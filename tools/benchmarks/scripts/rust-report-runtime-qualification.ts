import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const gatePath = "tools/support/compat/github/require-rust-tier.ts";
const needsPath = "tools/support/compat/github/require-needs-success.ts";
const hash = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
type Observation = { runtime: string; repetition: string; bootstrapMs: number; node: string; source: string; gates: Record<string, string>; packets: unknown[] };

if (process.argv[2] === "--compare") {
  const home = resolve(process.argv[3]);
  const reports = readdirSync(home).map((name) => JSON.parse(readFileSync(join(home, name, "report-observation.json"), "utf8")) as Observation);
  assert.equal(reports.length, 6);
  for (const runtime of ["vite-plus", "node"])
    assert.deepEqual(reports.filter((row) => row.runtime === runtime).map((row) => row.repetition).sort(), ["1", "2", "3"]);
  const first = reports[0];
  for (const row of reports) {
    assert.equal(row.node, "v24.14.0");
    assert.equal(row.source, "4a5515f110d01f8a7638e657203c3e0c924112a3");
    assert.deepEqual(row.gates, first.gates);
    assert.deepEqual(row.packets, first.packets);
  }
  const summary = ["# Rust report runtime qualification", "", "Six clean hosted jobs execute the unchanged source/product gates on the same source and Node pin.", "", "| runtime | bootstrap milliseconds | median |", "| --- | --- | ---: |"];
  for (const runtime of ["vite-plus", "node"]) {
    const samples = reports.filter((row) => row.runtime === runtime).map((row) => row.bootstrapMs).sort((a, b) => a - b);
    summary.push(`| ${runtime} | ${samples.join(", ")} | ${samples[1]} |`);
  }
  summary.push("", `${first.packets.length} API/CLI packets are byte-identical across every job; gate hashes and source identity match. This is bootstrap evidence, not whole-Check latency acceptance.`);
  writeFileSync("qualification-summary.md", summary.join("\n") + "\n");
  console.log(summary.join("\n"));
} else {
  const bootstrapMs = Date.now() - Number(readFileSync(String(process.env.BOOTSTRAP_START_FILE), "utf8").trim()) / 1e6;
  const { requireRustTier } = await import(pathToFileURL(resolve(gatePath)).href);
  const packets: unknown[] = [];
  for (const tier of ["source", "products"])
    for (const event of ["pull_request", "merge_group"]) {
      const ids = tier === "source" ? ["merge-rust-differential", "pr-rust-build"] : ["pr-rust-shard", "rust-feature-tests"];
      const ordinary = Object.fromEntries(ids.map((id) => [id, { result: "success" }]));
      const cases: { name: string; needs: unknown; run: string; features: string; exit?: number; error?: string }[] = [
        { name: "success", needs: ordinary, run: "true", features: "true", exit: 0 },
        { name: "disabled", needs: ordinary, run: "false", features: "true", error: "Rust source checks must run for every pull request and merge group" },
        { name: "missing", needs: {}, run: "true", features: "true", error: `Missing Rust tier job: ${ids[0]}` },
        { name: "extra", needs: { ...ordinary, unknown: { result: "success" } }, run: "true", features: "true", error: "Expected values to be strictly deep-equal" },
      ];
      for (const id of ids)
        for (const state of ["failure", "cancelled", "skipped"])
          cases.push({ name: `${id}-${state}`, needs: { ...ordinary, [id]: { result: state } }, run: "true", features: "true", exit: tier === "source" && event === "pull_request" && id === "merge-rust-differential" && state === "skipped" ? 0 : 1 });
      if (tier === "products")
        cases.push({ name: "no-feature-rows", needs: { ...ordinary, "rust-feature-tests": { result: "skipped" } }, run: "true", features: "false", exit: 0 });
      for (const row of cases) {
        let packet: unknown;
        try {
          const value = requireRustTier(event, row.run, row.needs, tier, row.features);
          assert.equal(row.error, undefined, row.name);
          assert.equal(value.exitCode, row.exit, row.name);
          packet = { result: value };
        } catch (error) {
          assert.ok(error instanceof Error);
          assert.ok(row.error, row.name);
          assert.ok(error.message.includes(row.error), error.message);
          packet = { error: { name: error.name, message: error.message } };
        }
        const actual = spawnSync(process.execPath, [gatePath, `--${tier}`], {
          encoding: "utf8",
          env: { ...process.env, GITHUB_EVENT_NAME: event, RUN_RUST: row.run, FEATURE_TESTS: row.features, NEEDS_JSON: JSON.stringify(row.needs) },
        });
        assert.equal(actual.error, undefined);
        if (row.error) {
          assert.notEqual(actual.status, 0);
          assert.ok(actual.stderr.includes(row.error), actual.stderr);
        } else {
          assert.equal(actual.status, row.exit);
          assert.equal(actual.stderr, "");
          assert.equal(actual.stdout, (packet as { result: { message: string } }).result.message + "\n");
        }
        packets.push({ tier, event, name: row.name, packet, status: actual.status, stdout: actual.stdout, stderr: actual.stderr });
      }
    }
  const report = {
    runtime: String(process.env.RUNTIME), repetition: String(process.env.REPETITION), bootstrapMs,
    node: process.version, source: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    gates: { [gatePath]: hash(gatePath), [needsPath]: hash(needsPath) }, packets,
  };
  writeFileSync("report-observation.json", JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ ...report, packets: packets.length }));
}
