/** Pure source/protocol controls only: never compile, mount or execute a candidate. */
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  CLASSIC_PRODUCTION_REF,
  CLASSIC_REFERENCE_SHA256,
  classicError,
  classicHash,
  classicModes,
  classicRuntimeCases,
  classicRustInventory,
  classicTargets,
  compareClassicMode,
  readClassicRuntimeReference,
  validateClassicInputHeader,
  validateClassicPublicPackets,
  type ClassicActualInput,
} from "./support/jsx-classic-map-runtime-contract.ts";
import {
  CLASSIC_CLEANUP_RESERVE_MS,
  CLASSIC_WORKER_CAP_MS,
  classicWorkerCap,
} from "./jsx-vapor-oracle/classic-map-scope.ts";

const read = (path: string) => fs.readFileSync(new URL(`../../${path}`, import.meta.url));
const reference = readClassicRuntimeReference();
function syntheticPackets(): ClassicActualInput {
  return {
    schema: "vize.jsx-classic-map-actual/v1",
    kind: "actual-normal-napi",
    candidate: {
      sourceRef: CLASSIC_PRODUCTION_REF,
      sourceTree: "6f9a2ec31f93eb5ce511d1ae3ea262c1c192a2e7",
      napiSha256: "0".repeat(64),
    },
    referenceSha256: CLASSIC_REFERENCE_SHA256,
    routes: classicRuntimeCases().map((input) => {
      // Synthetic schema controls are never sent to a runtime or reported as a
      // compiler capture; the real controller supplies the complete NAPI object.
      const actual: Record<string, unknown> = {
        code: "const render = () => null;",
        errors: [],
        warnings: [],
        scopedStyles: [],
        map: JSON.stringify({
          version: 3,
          sources: ["control.jsx"],
          sourcesContent: [input.source],
          names: [],
          mappings: "AAAA",
        }),
      };
      return {
        ...input,
        actual,
        ownKeys: Object.keys(actual),
        syntax: { status: 0, signal: null, error: null },
        captureError: null,
      };
    }),
  };
}

test("sixteen immutable originals define all eighty ordered public routes and thirty-two mode routes", () => {
  const rows = classicRuntimeCases();
  assert.equal(reference.cases.length, 16);
  assert.equal(rows.length, 80);
  for (const [index, row] of reference.cases.entries()) {
    assert.deepEqual(
      rows.slice(index * 5, index * 5 + 5).map((route) => route.target),
      classicTargets,
    );
    for (const route of rows.slice(index * 5, index * 5 + 5)) {
      assert.equal(route.source, row.source);
      assert.equal(route.sourceSha256, row.sourceSha256);
      assert.equal(route.options.sourceMap, true);
    }
    assert(row.positions.length > 0);
    for (const position of row.positions) {
      const point = position as {
        start: number;
        end: number;
        byteStart: number;
        byteEnd: number;
        originalBase64: string;
      };
      assert.equal(
        point.originalBase64,
        Buffer.from(row.source.slice(point.start, point.end)).toString("base64"),
      );
      assert.equal(point.byteStart, Buffer.byteLength(row.source.slice(0, point.start)));
      assert.equal(point.byteEnd, Buffer.byteLength(row.source.slice(0, point.end)));
    }
  }
});

test("complete public metadata preserves unknown fields and aggregates all malformed native rows", () => {
  const input = syntheticPackets();
  assert.deepEqual(validateClassicPublicPackets(input), {
    publicPackets: 80,
    mountedSources: 16,
    expectedModeRoutes: 32,
    expectedPhases: 128,
  });
  input.routes[1]!.actual!.unknownPublicFacet = { order: ["retain", "all"] };
  input.routes[1]!.actual!.errors = [{ message: "synthetic explicit refusal on another target" }];
  input.routes[1]!.actual!.code = "";
  delete input.routes[1]!.actual!.map;
  input.routes[1]!.ownKeys = Object.keys(input.routes[1]!.actual!);
  validateClassicPublicPackets(input);
  for (let index = 0; index < 80; index += 5)
    input.routes[index]!.actual!.errors = [{ message: "synthetic Native refusal" }];
  assert.throws(
    () => validateClassicPublicPackets(input),
    (error: unknown) => {
      assert(error instanceof AggregateError);
      assert.equal(error.errors.length, 16);
      return true;
    },
  );
});

test("source options ordering ownKeys maps diagnostics and capture errors are active negative controls", () => {
  const changes: ((input: ClassicActualInput) => void)[] = [
    (input) => {
      input.routes.reverse();
    },
    (input) => {
      input.routes.pop();
    },
    (input) => {
      input.routes[0]!.source += " ";
    },
    (input) => {
      input.routes[0]!.options.ssr = true;
    },
    (input) => {
      input.routes[0]!.ownKeys.reverse();
    },
    (input) => {
      input.routes[0]!.actual!.warnings = ["unexpected"];
    },
    (input) => {
      input.routes[0]!.actual!.map = JSON.stringify({
        version: 3,
        sources: ["control.jsx"],
        sourcesContent: ["different"],
        mappings: "AAAA",
      });
    },
    (input) => {
      input.routes[0]!.captureError = { message: "compile threw" };
    },
    (input) => {
      input.routes[0]!.syntax.status = 1;
    },
    (input) => {
      input.routes[0]!.actual!.extra = true;
    },
  ];
  for (const change of changes) {
    const input = syntheticPackets();
    change(input);
    assert.throws(() => validateClassicPublicPackets(input));
  }
  const fake = { ...syntheticPackets(), kind: "reference-as-input" };
  assert.throws(() => validateClassicInputHeader(fake));
});

test("all full reference phases compare strictly in both modes including known broader debt", () => {
  for (const row of reference.cases)
    for (const mode of classicModes) {
      const phases = structuredClone(row.expected[mode]);
      compareClassicMode(phases, row, mode);
      for (const field of ["html", "events", "observations", "warnings", "phase", "unknownFacet"]) {
        const mutation = structuredClone(phases) as Record<string, unknown>[];
        mutation[0]![field] = field === "html" ? "mutated" : ["mutated"];
        assert.throws(() => compareClassicMode(mutation, row, mode));
      }
      assert.throws(() => compareClassicMode(phases.slice(1), row, mode));
      assert.throws(() => compareClassicMode([...phases].reverse(), row, mode));
    }
});

test("twelve exact Rust names are authenticated authored facts and never historical positive replacements", () => {
  const groups = classicRustInventory();
  assert.equal(groups.length, 2);
  assert.equal(
    groups.reduce((sum, group) => sum + group.count, 0),
    12,
  );
  for (const group of groups) {
    const source = read(group.source);
    const expectedHash =
      group.package === "vize_l1_to_l2"
        ? "4ca7a5f5c8d81a79b1e9a87a753882e35441f2f67c06547cc1806bf642d858c0"
        : "bc712e88236c5ce3e9d74e97723b2a44181063d0d5b7e69d4916d186b26836f0";
    assert.equal(classicHash(source), expectedHash);
    const names = [...source.toString("utf8").matchAll(/#\[test\]\s+fn\s+([a-z_]+)\s*\(/gu)]
      .map((row) => group.filter + row[1]!)
      .sort();
    assert.deepEqual(group.names, names);
    assert.equal(group.namesSha256, classicHash(JSON.stringify(names) + "\n"));
    assert.equal(group.state, "AUTHORED_UNEXECUTED");
  }
});

test("only the reviewed optional callback and new mode export differ from the frozen trace helper", () => {
  let source = read("tests/tooling/support/jsx-component-reference-contract.ts").toString("utf8");
  const once = (before: string, after = "") => {
    assert.equal(source.split(before).length, 2);
    source = source.replace(before, after);
  };
  once(
    `async function trace(
  code: string,
  Vue: VueRuntime,
  observeChildren = false,
  onPhase?: (phase: unknown) => void,
) {`,
    "async function trace(code: string, Vue: VueRuntime, observeChildren = false) {",
  );
  once("    onPhase?.(phases.at(-1));\n");
  once(`
/** Additive actual-candidate route; old paired observers remain unchanged. */
export async function observeComponentValueCandidateMode(
  code: string,
  mode: "production" | "development",
  onPhase?: (phase: unknown) => void,
) {
  const runtime = mode === "production" ? Vue : (await loadDevelopment()).runtime;
  const linked = transformSync(code, {
    configFile: false,
    babelrc: false,
    plugins: [linker],
  }).code as string;
  return trace(linked, runtime, false, onPhase);
}
`);
  assert.equal(
    classicHash(source),
    "32a4b5b59cad338956258b998fdf05751f2d4aec1464ac58e382d92348b2d489",
  );
});

test("worker caps reserve cleanup inside the same original shared deadline without renewing it", () => {
  assert.equal(CLASSIC_WORKER_CAP_MS, 30_000);
  assert.equal(CLASSIC_CLEANUP_RESERVE_MS, 7_000);
  const ms = (value: number) => BigInt(value) * 1_000_000n;
  assert.equal(classicWorkerCap(ms(80 * 60_000), 0n), 30_000);
  assert.equal(classicWorkerCap(ms(35_000), 0n), 28_000);
  assert.equal(classicWorkerCap(ms(7_000), 0n), 0);
  assert.equal(classicWorkerCap(0n, ms(1)), 0);
  assert.throws(() => classicWorkerCap(ms(80 * 60_000 + 1), 0n));
});

test("aggregate comparisons retain all nested error details", () => {
  const error = new AggregateError(
    [new Error("route-a", { cause: new Error("facet") }), new Error("route-b")],
    "both routes",
  );
  const text = JSON.stringify(classicError(error));
  for (const message of ["both routes", "route-a", "route-b", "facet"])
    assert(text.includes(message));
});
