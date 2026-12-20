/** Resident mapper probe for the projects created by content-mapper-pair.ts.
 * Cold measures spawn through the first reply, with the filesystem cache warm.
 * Subsequent transforms exclude fixture writes. Only the imported file changes
 * in the dependency step. Both repairs must reproduce the initial packet.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LspPeer } from "./lsp-vs-volar-wire.ts";
import { balancedOrders, quantile } from "./content-mapper-pair-report.ts";
import { COMPILER_OPTIONS } from "./scale-project-generator.ts";

const original = `<script setup lang="ts">
import type { Props } from "./probe-props"
defineProps<Props>()
</script>
<template><div>{{ first }}</div></template>
`;
const edited = original.replace("{{ first }}", "{{ first.toUpperCase() }}");
const props = "export interface Props { first: string }\n";
const changedProps = "export interface Props { first: string; editedDependency?: number }\n";
const phases = ["cold", "warm", "no-op", "leaf-edit", "dependency-edit", "repair"] as const;
type Phase = (typeof phases)[number];
type Packet = { text: string; mappings: unknown[]; diagnostics: unknown[] };
type Sample = { phase: Phase; ms: number };
type Session = { peakRssKiB?: number; build: string; sha256: string; samples: Sample[] };
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

export function verifyEditCycle(
  initial: Packet,
  cycle: Record<"unchanged" | "leaf" | "leafRepair" | "dependency" | "dependencyRepair", Packet>,
): void {
  assert.ok(initial.text && initial.mappings.length > 0);
  assert.deepEqual(initial.diagnostics, []);
  assert.doesNotMatch(initial.text, /editedDependency/);
  assert.deepEqual(cycle.unchanged, initial, "no-op changed the packet");
  assert.notEqual(cycle.leaf.text, initial.text, "ignored leaf edit");
  assert.match(cycle.leaf.text, /first\.toUpperCase\(\)/);
  assert.deepEqual(cycle.leaf.diagnostics, []);
  assert.deepEqual(cycle.leafRepair, initial, "leaf repair changed the packet");
  assert.match(cycle.dependency.text, /editedDependency/, "stale imported props");
  assert.deepEqual(cycle.dependency.diagnostics, []);
  assert.deepEqual(cycle.dependencyRepair, initial, "dependency repair changed the packet");
}

async function session(
  project: string,
  build: string,
  bin: string,
  sfcs: number,
): Promise<Session> {
  const fileName = join(project, "src/App.vue");
  const dependency = join(project, "src/probe-props.ts");
  const source = join(project, "src");
  const files = readdirSync(source, { encoding: "utf8", recursive: true })
    .filter((name) => name.endsWith(".vue"))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  assert.equal(files.length, sfcs, "incomplete generated project");
  const backup = readFileSync(fileName);
  const samples: Sample[] = [];
  const raw = createHash("sha256");
  writeFileSync(dependency, props, { flag: "wx" });
  try {
    writeFileSync(fileName, original);
    const started = performance.now();
    const child = spawn(bin, ["content-mapper"], { cwd: project, stdio: "pipe" });
    const close = once(child, "close");
    child.stdout.on("data", (bytes: Buffer) => raw.update(bytes));
    const peer = new LspPeer(child, build);
    try {
      await peer.request("initialize", { positionEncodings: ["utf-8", "utf-16"], locale: "en" });
      await peer.request("openProject", {
        configFileName: join(project, "tsconfig.json"),
        projectHandle: "pair",
        options: {},
        compilerOptions: COMPILER_OPTIONS,
      });
      async function transform(phase: Phase, content = original, start = performance.now()) {
        const result = await peer.request<Packet>("transform", {
          fileName,
          content,
          projectHandle: "pair",
        });
        samples.push({ phase, ms: performance.now() - start });
        return result;
      }
      const initial = await transform("cold", original, started);
      // Exercise the entire generated corpus in this resident process before
      // measuring the hot file. Include the priming replies in the wire digest.
      for (const relative of files) {
        const other = join(source, relative);
        if (other === fileName) continue;
        const result = await peer.request<Packet>("transform", {
          fileName: other,
          content: readFileSync(other, "utf8"),
          projectHandle: "pair",
        });
        assert.ok(result.text, relative);
      }
      assert.deepEqual(await transform("warm"), initial);
      for (let i = 0; i < 20; i++) {
        const unchanged = await transform("no-op");
        const leaf = await transform("leaf-edit", edited);
        const leafRepair = await transform("repair");
        writeFileSync(dependency, changedProps);
        const dependencyEdit = await transform("dependency-edit");
        writeFileSync(dependency, props);
        const dependencyRepair = await transform("repair");
        verifyEditCycle(initial, {
          unchanged,
          leaf,
          leafRepair,
          dependency: dependencyEdit,
          dependencyRepair,
        });
      }
      let peakRssKiB: number | undefined;
      if (process.platform === "linux") {
        const status = readFileSync("/proc/" + child.pid + "/status", "utf8");
        peakRssKiB = Number(/^VmHWM:\s+(\d+) kB$/m.exec(status)?.[1]);
        assert.ok(peakRssKiB > 0, "missing mapper peak RSS");
      }
      child.stdin.end();
      const [code] = await close;
      assert.equal(code, 0, peer.stderr);
      return { build, peakRssKiB, sha256: raw.digest("hex"), samples };
    } finally {
      if (child.exitCode === null) child.kill();
    }
  } finally {
    writeFileSync(fileName, backup);
    unlinkSync(dependency);
  }
}

export function summarizeEdits(sessions: Session[], runs: number) {
  assert.ok(Number.isSafeInteger(runs) && runs > 0);
  assert.equal(sessions.length, 4 * runs);
  assert.equal(
    new Set(sessions.map((s) => s.sha256)).size,
    1,
    "edit reply bytes differ across builds or runs",
  );
  return ["base", "head"].flatMap((build) => {
    const own = sessions.filter((s) => s.build === build);
    assert.equal(own.length, 2 * runs);
    return phases.map((phase) => {
      const values = own.flatMap(({ samples }) => {
        const latencies = samples.filter((s) => s.phase === phase).map((s) => s.ms);
        const count = phase === "cold" || phase === "warm" ? 1 : phase === "repair" ? 40 : 20;
        assert.equal(latencies.length, count, phase);
        assert.ok(latencies.every((value) => Number.isFinite(value) && value >= 0));
        return latencies;
      });
      return {
        build,
        phase,
        n: values.length,
        p50: quantile(values, 0.5),
        p95: quantile(values, 0.95),
      };
    });
  });
}

async function main() {
  const [root, out, sizes, count, base, head] = process.argv.slice(2);
  assert.ok(root && out && sizes && count && base && head);
  const runs = Number(count);
  assert.ok(Number.isSafeInteger(runs) && runs >= 1 && runs <= 99);
  const bins = { base, head };
  const binaries = { base: sha(readFileSync(base)), head: sha(readFileSync(head)) };
  const results = [];
  for (const sfcs of sizes.split(",").map(Number)) {
    assert.ok(Number.isSafeInteger(sfcs) && sfcs > 0, "invalid SFC size");
    const project = join(root, "vue-" + sfcs);
    const sessions: Session[] = [];
    for (let i = 0; i < runs; i++) {
      for (const order of balancedOrders(["base", "head"] as const, i)) {
        for (const build of order) sessions.push(await session(project, build, bins[build], sfcs));
      }
    }
    results.push({ sfcs, summary: summarizeEdits(sessions, runs), sessions });
  }
  writeFileSync(
    join(out, "edit-phases.json"),
    JSON.stringify({ runs, binaries, results }, null, 2) + "\n",
  );
  console.log(
    "### Mapper edit latency in milliseconds\n\nCold includes process startup with warm filesystem caches. Warm repeats the first transform after every SFC has been projected. The edit cycles check both repairs. Linux session peak RSS is recorded in the JSON artifact.\n",
  );
  console.log("| SFCs | build | phase | n | p50 | p95 |\n|---|---|---|---|---|---|");
  for (const { sfcs, summary } of results)
    for (const { build, phase, n, p50, p95 } of summary)
      console.log(
        "| " + [sfcs, build, phase, n, p50.toFixed(3), p95.toFixed(3)].join(" | ") + " |",
      );
}

if (import.meta.main) await main();
