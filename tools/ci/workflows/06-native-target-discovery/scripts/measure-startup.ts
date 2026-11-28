import assert from "node:assert/strict";
import path from "node:path";
import { success } from "../../../../support/config/windows_consumer/common.ts";
import { consumerEnvironment, output, recorder, writeJson } from "./common.ts";
import type { InstalledConsumer } from "./consumer.ts";

interface Sample {
  readonly consumer: string;
  readonly round: number;
  readonly wallMilliseconds: number;
  readonly userSeconds: number;
  readonly systemSeconds: number;
  readonly maximumResidentBytes: number;
}

function timeValue(stderr: string, name: string): number {
  const line = stderr.match(new RegExp(`^${name}\\s+([\\d.]+)$`, "mu"));
  assert(line, `macOS time must report ${name}`);
  const value = Number(line[1]);
  assert(Number.isFinite(value) && value >= 0);
  return value;
}

function median(values: readonly number[]): number {
  assert(values.length > 0);
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Retains raw A/A and A/B ordinary startup evidence without any tracing preload. */
export function measureStartup(
  base: InstalledConsumer,
  control: InstalledConsumer,
  head: InstalledConsumer,
) {
  assert.equal(process.platform, "darwin");
  const environment = consumerEnvironment();
  assert.equal(environment.NODE_OPTIONS, undefined);
  assert.equal(environment.VIZE_NATIVE_TARGET_TRACE, undefined);
  const reports = [];
  for (const [label, args] of [
    ["version", ["--version"]],
    ["help", ["--help"]],
  ] as const) {
    const expected = recorder.run(
      `startup-expected-${label}`,
      [process.execPath, base.cli, ...args],
      base.root,
      environment,
    );
    success(expected);
    for (const consumer of [base, control, head]) {
      for (let index = 0; index < 3; index++) {
        const warm = recorder.run(
          `warm-${label}-${consumer.id}-${index}`,
          [process.execPath, consumer.cli, ...args],
          consumer.root,
          environment,
        );
        success(warm);
        assert.equal(warm.stdout, expected.stdout);
        assert.equal(warm.stderr, expected.stderr);
      }
    }
    const samples: Sample[] = [];
    for (let round = 0; round < 16; round++) {
      const sequence = round % 2 ? [head, base, control, base] : [base, control, base, head];
      for (const [position, consumer] of sequence.entries()) {
        const packet = recorder.run(
          `startup-${label}-${round}-${position}-${consumer.id}`,
          ["/usr/bin/time", "-lp", process.execPath, consumer.cli, ...args],
          consumer.root,
          environment,
        );
        success(packet);
        assert.equal(packet.stdout, expected.stdout);
        const resident = packet.stderr.match(/^\s*(\d+)\s+maximum resident set size$/mu);
        assert(resident, "macOS time must report maximum resident bytes");
        assert(Number(resident[1]) > 0, "resident memory cannot be a missing or zero measurement");
        // The parent measures wall time at higher resolution than time's two decimal places.
        // The same uninstrumented command family and measurement surround every sample.
        timeValue(packet.stderr, "real");
        samples.push({
          consumer: consumer.id,
          round,
          wallMilliseconds: packet.durationMs,
          userSeconds: timeValue(packet.stderr, "user"),
          systemSeconds: timeValue(packet.stderr, "sys"),
          maximumResidentBytes: Number(resident[1]),
        });
      }
    }
    const metrics = [
      "wallMilliseconds",
      "userSeconds",
      "systemSeconds",
      "maximumResidentBytes",
    ] as const;
    const medians = [base, control, head].map((consumer) => ({
      consumer: consumer.id,
      metrics: Object.fromEntries(
        metrics.map((metric) => [
          metric,
          median(
            samples
              .filter((sample) => sample.consumer === consumer.id)
              .map((sample) => sample[metric]),
          ),
        ]),
      ),
    }));
    reports.push({ label, args, samples, medians });
  }
  const report = {
    format: "vize.native-target.ordinary-startup",
    formatVersion: 1,
    node: process.version,
    executable: process.execPath,
    tracing: false,
    comparison: "interleaved A/A and A/B with three independently installed consumers",
    performanceAcceptance: "requires review against the retained A/A control; no tolerance waiver",
    reports,
  };
  writeJson(path.join(output, "ordinary-startup.json"), report);
  return report;
}
