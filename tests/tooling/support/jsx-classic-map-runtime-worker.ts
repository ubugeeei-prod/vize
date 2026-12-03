/** One actual compiled original and Vue mode, in the inherited owned group. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  classicError,
  classicHash,
  classicModes,
  classicRuntimeCases,
  compareClassicMode,
  readClassicRuntimeReference,
  validateClassicInputHeader,
  validateClassicPublicRow,
  type ClassicMode,
} from "./jsx-classic-map-runtime-contract.ts";

export async function runClassicMode(
  inputFile: string,
  caseIndex: number,
  mode: ClassicMode,
  output: string,
) {
  assert(Number.isSafeInteger(caseIndex) && caseIndex >= 0 && caseIndex < 16);
  assert(classicModes.includes(mode));
  const reference = readClassicRuntimeReference(),
    original = reference.cases[caseIndex]!;
  const parsed: unknown = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(inputFile)),
  );
  validateClassicInputHeader(parsed);
  const route = parsed.routes[caseIndex * 5],
    expectedInput = classicRuntimeCases()[caseIndex * 5]!;
  assert(!fs.existsSync(output), "fresh per-mode evidence directory");
  fs.mkdirSync(output, { recursive: true });
  const actual: unknown[] = [];
  let failure: unknown = null;
  const phaseFd = fs.openSync(path.join(output, "actual-phases.ndjson"), "wx");
  const save = () =>
    fs.writeFileSync(
      path.join(output, "observation.json"),
      JSON.stringify(
        {
          id: original.id,
          mode,
          candidate: parsed.candidate,
          original,
          route: route ?? null,
          actual,
          failure,
          scope: "actual normal-NAPI module in one pinned Vue runtime; completed phases only",
        },
        null,
        2,
      ) + "\n",
    );
  save();
  try {
    validateClassicPublicRow(route, expectedInput);
    assert(route?.actual && typeof route.actual.code === "string");
    const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
    for (const runtimeMode of classicModes) {
      const provider = reference.runtimes[runtimeMode];
      assert.equal(classicHash(fs.readFileSync(require.resolve(provider.entry))), provider.sha256);
    }
    const observer = await import("./jsx-component-reference-contract.ts");
    const phases = await observer.observeComponentValueCandidateMode(
      route.actual.code,
      mode,
      (phase) => {
        actual.push(phase);
        fs.writeSync(phaseFd, JSON.stringify(phase) + "\n");
        fs.fsyncSync(phaseFd);
        save();
      },
    );
    assert.deepEqual(actual, phases, "callback retains every completed actual phase");
    compareClassicMode(actual, original, mode);
  } catch (error) {
    failure = classicError(error);
  } finally {
    fs.fsyncSync(phaseFd);
    fs.closeSync(phaseFd);
    save();
  }
  return { id: original.id, mode, phases: actual.length, passed: failure === null, failure };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input, index, mode, output] = process.argv.slice(2);
  assert(input && index && output && (mode === "production" || mode === "development"));
  const result = await runClassicMode(input, Number(index), mode, output);
  process.stdout.write(JSON.stringify(result) + "\n");
  process.exitCode = result.passed ? 0 : 1;
}
