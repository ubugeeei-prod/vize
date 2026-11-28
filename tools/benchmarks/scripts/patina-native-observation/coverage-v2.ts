import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as historical from "./plan.ts";
import { bareNativeNames, historicalCoverage, sfcSlotNames } from "./plan-v2.ts";
import { hash, write } from "./shared.ts";

export const historicalFiles = [
  {
    file: "tools/benchmarks/scripts/patina-native-observation/plan.ts",
    sha256: "de8014753bd30d59bd2f6d759bc54b0d43e65ce9a7bb06723520c5b0ba4ade97",
  },
  {
    file: "tools/benchmarks/observers/patina-native.rs",
    sha256: "c6ff1eea9c247474d00c8ecd150b6ef9bc6c738bcaccc692a30f28f8c3068138",
  },
] as const;

export function verifyHistoricalFiles(root: string) {
  for (const entry of historicalFiles)
    assert.equal(
      createHash("sha256")
        .update(readFileSync(join(root, entry.file)))
        .digest("hex"),
      entry.sha256,
      `frozen historical source changed: ${entry.file}`,
    );
}

export async function retainHistoricalCoverage(
  out: string,
  inputFiles: ReadonlyMap<string, string>,
  sources: { base: string; head: string },
) {
  const inventory = new Map<string, { path: string; sha256: string }>();
  for (const { lane, count } of historical.coordinates) {
    const key = `${historical.inputKey(lane.base)}-${count}`;
    if (inventory.has(key)) continue;
    const path = inputFiles.get(key);
    assert.ok(path, `original input corpus dropped: ${key}`);
    const sha256 = await hash(path);
    const expected = createHash("sha256").update(historical.inputs(lane.base, count)).digest("hex");
    assert.equal(sha256, expected, `original input bytes changed: ${key}`);
    inventory.set(key, { path, sha256 });
  }
  const coverage = [];
  for (const row of historicalCoverage()) {
    const originalInput = inventory.get(`${row.original.input_key}-${row.original.count}`);
    assert.ok(originalInput);
    const refusals = [];
    if (row.refusal_control)
      for (const side of ["base", "head"] as const) {
        const path = join(out, "controls", `${side}-${row.refusal_control}.stdout`);
        const packet = JSON.parse(readFileSync(path, "utf8"));
        assert.equal(packet.identity.schema, "vize.patina.native-observer.v2");
        assert.equal(packet.identity.source, sources[side]);
        assert.equal(packet.family, "old-native");
        assert.equal(packet.route, row.original.lane.base.route);
        assert.equal(packet.refusal, 'UnprovidedRule { rule: "vue/no-deprecated-slot-attribute" }');
        assert.equal(packet.files_read, 1);
        assert.equal(packet.files_attempted, 1);
        refusals.push({ side, path, sha256: await hash(path), source: sources[side], packet });
      }
    coverage.push({ ...row, original_input: originalInput, actual_refusals: refusals });
  }
  assert.equal(coverage.length, 75);
  assert.equal(coverage.filter((row) => row.positive_coordinate).length, 65);
  assert.equal(coverage.filter((row) => row.refusal_control).length, 10);
  assert.deepEqual(
    [...bareNativeNames, ...sfcSlotNames].sort(),
    [...historical.oldNativeNames].sort(),
    "original rule inventory dropped or duplicated a rule",
  );
  write(join(out, "historical-plan-coverage.json"), {
    schema: "vize.patina.historical-plan-coverage.v2",
    historical_revision: "6d5a6784f639194e75ad537a4745730b94a05381",
    historical_files: historicalFiles,
    historical_plan_valid: false,
    historical_reason: "two original-SFC capabilities were mistaken for bare-template capabilities",
    historical_failed_run: 46152279315,
    historical_failed_artifact: 15267006385,
    historical_failed_artifact_sha256:
      "3746f87d857bac81287ca53b6d69da7c7303b771fe9eedd08065754434d4bf07",
    refusal_scope:
      "one actual file attempt per side/route proves the registry capability refusal; not a timed arm or full-corpus native execution",
    coordinates: coverage,
    dropped_original_coordinates: [],
    dropped_original_rules: [],
    dropped_original_input_corpora: [],
    performance_accepted: false,
    default_native_credit: false,
    issue_completion_credit: false,
  });
}
