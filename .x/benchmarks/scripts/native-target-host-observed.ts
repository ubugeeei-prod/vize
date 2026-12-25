/** Preserve complete observed native work while allowing the host to partition batches differently. */
import assert from "node:assert/strict";

export interface NativeCall {
  phase: string;
  api: string;
  files: number;
  input: unknown[];
  result: unknown;
}

function object(value: unknown): Record<string, unknown> {
  assert(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

/** Only the API's documented packet clocks vary; nested metadata remains observable. */
export function resultSnapshot(api: string, value: unknown): unknown {
  const result = object(structuredClone(value));
  delete result.timeMs;
  if (api === "compileSfcBatchForTargets") {
    assert(Array.isArray(result.targets));
    for (const target of result.targets) delete object(target).timeMs;
  }
  return result;
}

export function observedNativeWork(calls: NativeCall[]) {
  const work: Record<string, number> = {};
  const counts: Record<string, number> = {};
  const packets: string[] = [];
  for (const call of calls) {
    assert.equal(typeof call.phase, "string");
    assert(Number.isInteger(call.files) && call.files > 0);
    const key = `${call.phase}/${call.api}`;
    work[key] = (work[key] ?? 0) + call.files;
    if (call.api === "compileSfc") {
      assert.equal(call.files, 1);
      packets.push(JSON.stringify([key, call.input, call.result]));
      continue;
    }
    assert(["compileSfcBatchForTargets", "compileSfcBatchWithResults"].includes(call.api));
    const inputs = call.input[0];
    assert(Array.isArray(inputs));
    assert.equal(inputs.length, call.files);
    const root = object(call.result);
    const multi = call.api === "compileSfcBatchForTargets";
    const targets = multi ? root.targets : [root];
    assert(Array.isArray(targets));
    if (multi) {
      assert(Array.isArray(call.input[2]));
      assert.equal(targets.length, call.input[2].length);
      assert(Array.isArray(root.dependenciesShared));
      assert.equal(root.dependenciesShared.length, inputs.length);
      assert(root.dependenciesShared.every((value) => typeof value === "boolean"));
    }
    const { targets: _targets, dependenciesShared: shared, ...rootMetadata } = multi ? root : {};
    for (const [targetIndex, targetValue] of targets.entries()) {
      const target = object(targetValue);
      const { results, successCount, failedCount, ...targetMetadata } = target;
      assert(Array.isArray(results));
      assert.equal(results.length, inputs.length);
      assert(
        typeof successCount === "number" && Number.isInteger(successCount) && successCount >= 0,
      );
      assert(typeof failedCount === "number" && Number.isInteger(failedCount) && failedCount >= 0);
      assert.equal(successCount + failedCount, inputs.length);
      for (const [name, count] of [
        ["successCount", successCount],
        ["failedCount", failedCount],
      ] as const) {
        const countKey = `${key}/${targetIndex}/${name}`;
        counts[countKey] = (counts[countKey] ?? 0) + count;
      }
      for (const [index, input] of inputs.entries()) {
        const row = object(results[index]);
        assert.equal(row.path, object(input).path, "native rows retain the exact input order/path");
        packets.push(
          JSON.stringify([
            key,
            input,
            call.input.slice(1),
            targetIndex,
            rootMetadata,
            targetMetadata,
            multi ? (shared as boolean[])[index] : null,
            row,
          ]),
        );
      }
    }
  }
  // Multiplicity, all request options, every row field and dependency-sharing flags survive sorting.
  return { work, counts, packets: packets.sort() };
}
