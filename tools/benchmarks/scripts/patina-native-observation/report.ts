import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { write } from "./shared.ts";

export function median(values: number[]): number {
  assert.ok(values.length > 0 && values.every((value) => Number.isFinite(value) && value > 0));
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

export function comparison(triplets: any[], read: (sample: any) => number) {
  const base = triplets.map((row) => read(row.base1)),
    head = triplets.map((row) => read(row.head));
  const aa = triplets.map((row) => Math.abs(read(row.base2) / read(row.base1) - 1));
  const old = median(base),
    next = median(head),
    spread = [...aa].sort((a, b) => a - b)[Math.floor(aa.length / 2)]!;
  return {
    base: old,
    head: next,
    delta_percent: (next / old - 1) * 100,
    aa_median_spread_percent: spread * 100,
    raw: { base, head, aa },
  };
}

export function publish(out: string, rows: any[], provenance: unknown) {
  const summary = rows.map((row) => ({
    id: row.id,
    phase: row.phase,
    files: row.count,
    api: comparison(row.triplets, (sample) => Number(sample.packet.elapsed_ns)),
    cpu: comparison(row.triplets, (sample) =>
      Number(BigInt(sample.resource.cpu_user_us) + BigInt(sample.resource.cpu_system_us)),
    ),
    rss: comparison(row.triplets, (sample) => Number(sample.resource.rss_kib)),
    process_wall: comparison(row.triplets, (sample) => Number(sample.resource.wall_ns)),
    heap: row.heap.map((sample: any) => ({
      arm: sample.arm,
      counters: sample.packet.heap,
      source: sample.packet.identity.source,
    })),
  }));
  const result = {
    schema: "vize.patina.native-observation.v2",
    provenance,
    rows: summary,
    packet_scope_complete: true,
    observation_complete: true,
    performance_accepted: false,
    default_native_credit: false,
    issue_completion_credit: false,
    historical_plan_valid: false,
    historical_plan_credit: false,
    historical_coverage: "historical-plan-coverage.json",
    scope:
      "public Rust API on the source-owned release graph with System allocator; synthetic direct-API file batches; no CLI discovery, real-project, default switch or stability qualification",
    resource_scope:
      "API wall excludes input loading, warmup and summary; process CPU/RSS includes them. CPU includes waited descendants; RSS follows Linux RUSAGE_CHILDREN largest-child semantics, not tree-summed or observer memory. Heap uses a separate ProfilingAllocator binary and is never a latency observation.",
  };
  write(join(out, "report.json"), result);
  const cell = (value: any, scale = 1) =>
    `${(value.base / scale).toFixed(2)} → ${(value.head / scale).toFixed(2)} (${value.delta_percent.toFixed(2)}%; A/A ${value.aa_median_spread_percent.toFixed(2)}%)`;
  const markdown = [
    "# Patina native API observations",
    "",
    "All complete packets and actual callback envelopes matched before measurement. Performance interpretation and integration approval remain pending.",
    "The original 75-coordinate plan remains invalid and uncredited: two SFC capabilities were mistaken for bare-template callbacks. V2 retains its 65 valid coordinates and original input corpora, adds genuine 13-rule bare and two-rule original-SFC controls, and records all 75 historical coordinate mappings separately.",
    "",
    "| Lane | Phase | Files | API µs | Process CPU µs | Process peak RSS KiB |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
    ...summary.map(
      (row) =>
        `| ${row.id} | ${row.phase} | ${row.files} | ${cell(row.api, 1_000)} | ${cell(row.cpu)} | ${cell(row.rss)} |`,
    ),
    "",
    "Five rotating A₁/head/A₂ triplets run per coordinate, with one first-file warmup for warm coordinates. Cold includes linter construction and first lint; reused-arena rows reset only after dropping each owned result. Full packets, source/compiler/lock/flag/build/callback receipts and separate raw heap/CPU/RSS packets are retained.",
    "",
    "These are synthetic public Rust API observations using System allocator. Process CPU/RSS includes input loading, one warmup when selected, work and the small result summary. Instrumented heap windows exclude observer formatting. No default-native, zero-fallback, issue-completion or stability credit is assigned.",
    "",
  ].join("\n");
  writeFileSync(join(out, "summary.md"), markdown, { flag: "wx" });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
}
