import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type {
  ClockInterval,
  NativeReceipt,
  RunProgram,
  SourceBuild,
  SourceRole,
} from "./imported-props-types.ts";

/** perf --clockid mono and Node's Linux hrtime use CLOCK_MONOTONIC. */
export function measuredStacks(script: string, phases: Record<string, ClockInterval>): string[] {
  const intervals = Object.values(phases).map(({ startNs, endNs }): [bigint, bigint] => [
    BigInt(startNs),
    BigInt(endNs),
  ]);
  return script.split(/\n\s*\n/u).filter((block) => {
    const timestamp = block
      .split("\n")
      .at(0)
      ?.match(/\s(\d+)\.(\d+):\s/u);
    const seconds = timestamp?.at(1),
      fraction = timestamp?.at(2);
    if (!seconds || !fraction) return false;
    const nanos = BigInt(seconds) * 1_000_000_000n + BigInt(fraction.padEnd(9, "0"));
    return intervals.some(([start, end]) => start <= nanos && nanos <= end);
  });
}

/** Additional sampled invocations never enter the accepted timing medians. */
export function profileNative(
  run: RunProgram,
  worker: string,
  images: Record<SourceRole, string>,
  sourceFor: (role: SourceRole) => SourceBuild,
  fixture: string,
  out: string,
  shape: string,
  expectedOutput: string,
  expectedCompatibility: string,
): void {
  const perf = process.env.IMPORTED_PROPS_PERF;
  if (!perf) return;
  const plans: { threads: number; chunk: number; side: SourceRole; round: number }[] = [];
  if (["inline-1", "barrel-800"].includes(shape)) {
    for (const threads of [1, 16]) {
      plans.push({ threads, chunk: shape === "inline-1" ? 32 : 128, side: "head", round: 0 });
    }
  }
  if (["local-1", "separate-20"].includes(shape)) {
    const roles: SourceRole[] = ["base", "head", "aa"];
    for (let round = 0; round < 3; round++) {
      for (let position = 0; position < roles.length; position++) {
        const side = roles.at((position + round) % roles.length);
        assert(side);
        plans.push({ threads: 4, chunk: shape === "local-1" ? 1000 : 128, side, round });
      }
    }
  }
  for (const { threads, chunk, side, round } of plans) {
    const name = `profile-${shape}-t${threads}-c${chunk}-${side}-r${round}`;
    const receipt = path.join(out, `${name}.json`);
    const data = path.join(out, `${name}.perf.data`);
    run(
      perf,
      [
        "record",
        "-e",
        "cpu-clock",
        "-F",
        "999",
        "--clockid",
        "mono",
        "--call-graph",
        "dwarf,65528",
        "-o",
        data,
        "--",
        process.execPath,
        worker,
        "native",
        images[side],
        fixture,
        String(chunk),
        receipt,
      ],
      out,
      name,
      { RAYON_NUM_THREADS: String(threads) },
    );
    const result = JSON.parse(fs.readFileSync(receipt, "utf8")) as NativeReceipt;
    const { cold, warm } = result;
    assert.equal(result.bindingSha256, sourceFor(side).imageSha256);
    assert.equal(result.buildToken, sourceFor(side).token);
    assert.equal(cold.output.sha256, expectedOutput);
    assert.equal(warm.output.sha256, expectedOutput);
    assert.equal(result.compatibility.sha256, expectedCompatibility);
    const script = run(perf, ["script", "--ns", "-i", data], out, `${name}-script`);
    const blocks = measuredStacks(script, { cold, warm });
    const coldBlocks = measuredStacks(script, { cold }),
      warmBlocks = measuredStacks(script, { warm });
    assert(
      coldBlocks.length > 20 && warmBlocks.length > 20,
      "sampled stacks must cover each measured cold and warm interval",
    );
    fs.writeFileSync(path.join(out, `${name}.native-stacks.txt.gz`), gzipSync(blocks.join("\n\n")));
    fs.writeFileSync(path.join(out, `${name}.all-stacks.txt.gz`), gzipSync(script));
    const summarize = (selected: string[]) => {
      const self = new Map<string, number>();
      const inclusive = new Map<string, number>();
      for (const block of selected) {
        const frames = block
          .split("\n")
          .slice(1)
          .map((line) =>
            line
              .trim()
              .replace(/^[a-f0-9]+\s+/u, "")
              .replace(/\+0x[0-9a-f]+(?=\s|$)/u, ""),
          )
          .filter(Boolean);
        const leaf = frames.at(0);
        if (leaf) self.set(leaf, (self.get(leaf) ?? 0) + 1);
        for (const frame of new Set(frames)) inclusive.set(frame, (inclusive.get(frame) ?? 0) + 1);
      }
      const top = (counts: Map<string, number>) =>
        [...counts].sort((a, b) => b[1] - a[1]).slice(0, 80);
      return { samples: selected.length, self: top(self), inclusive: top(inclusive) };
    };
    fs.writeFileSync(
      path.join(out, `${name}.summary.json`),
      JSON.stringify(
        {
          event: "cpu-clock",
          frequencyHz: 999,
          clock: "CLOCK_MONOTONIC",
          source: sourceFor(side).sha,
          bindingSha256: result.bindingSha256,
          side,
          round,
          threads,
          chunk,
          ...summarize(blocks),
          cold: {
            startNs: cold.startNs,
            endNs: cold.endNs,
            wallMs: cold.wallMs,
            cpuMs: cold.cpuMs,
            nativeCoreMs: cold.nativeCoreMs,
            ...summarize(coldBlocks),
          },
          warm: {
            startNs: warm.startNs,
            endNs: warm.endNs,
            wallMs: warm.wallMs,
            cpuMs: warm.cpuMs,
            nativeCoreMs: warm.nativeCoreMs,
            ...summarize(warmBlocks),
          },
        },
        null,
        2,
      ),
    );
    const scriptLog = path.join(out, `${name}-script.log`);
    fs.writeFileSync(`${scriptLog}.gz`, gzipSync(fs.readFileSync(scriptLog)));
    fs.rmSync(scriptLog);
    fs.rmSync(data);
  }
}
