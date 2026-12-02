import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildArtifact,
  commands,
  json,
  metadataCommands,
  metadataContexts,
  record,
  requireExit,
  requireFullObservationEquality,
  utf8,
  validateHarness,
  validateMetadata,
  validateObservation,
  validateTypeWorld,
  typeWorldNames,
  typeQueryNames,
  typePropertyExpressions,
  typeEventExpressions,
} from "./evidence.ts";
import { childEnvironment, verifyPlan } from "./runner.ts";
import { cacheNames, fixtures } from "./fixtures.ts";
import { supervisionPlan, validateSupervision } from "./budget.ts";
function syntheticObservation(): Record<string, unknown> {
  const observations = fixtures.map((fixture) => {
    const programs = [...fixture.source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map(
      (match) => {
        const attrs = match[1],
          text = match[2];
        assert.notEqual(attrs, undefined);
        assert.notEqual(text, undefined);
        if (attrs === undefined || text === undefined || match.index === undefined)
          throw new Error("synthetic fixture parse");
        const opener = match[0].indexOf(">") + 1;
        const start = Buffer.byteLength(fixture.source.slice(0, match.index + opener));
        const end = start + Buffer.byteLength(text);
        const recovered = text.includes("broken=");
        return {
          role: attrs.includes("setup") ? "setup" : "ordinary",
          source: text,
          start,
          end,
          requestedProfile: "profile",
          programProfile: "profile",
          panicked: false,
          diagnosticsCount: recovered ? 1 : 0,
          statements: text.length ? 1 : 0,
          fullProgram: "synthetic Program for pure guard control",
          fullDiagnostics: recovered ? "[diagnostic]" : "[]",
          declarationStatus: recovered ? "Recovered" : "complete",
          declarations:
            text.length > 0 && !recovered
              ? [
                  {
                    name: "synthetic",
                    source: text.slice(0, 1),
                    start,
                    end: start + Buffer.byteLength(text.slice(0, 1)),
                    kind: "Variable(Const)",
                    export: "Local",
                  },
                ]
              : [],
        };
      },
    );
    const container = fixture.expected === "container";
    return {
      name: fixture.name,
      expected: fixture.expected,
      source: fixture.source,
      containerStatus: container ? "refused" : "complete",
      containerDiagnostics: container ? "synthetic diagnostic" : null,
      programs: container ? [] : programs,
      products: {
        status: container ? "container" : fixture.expected === "complete" ? "complete" : "refused",
        refusal: container
          ? "container unavailable"
          : fixture.expected === "syntax"
            ? "Effect(Syntax(Recovered))"
            : fixture.expected === "external"
              ? "ExternalScript"
              : null,
        ordinary: [],
        setup: [],
        edges: fixture.expected === "complete" ? [{ from: "next", to: "source" }] : [],
        summary:
          fixture.expected === "complete"
            ? { edgeCount: 1, nodeCount: 2, cycleCount: 0, cycleNodeCount: 0 }
            : null,
        cycle: null,
      },
      compile: container
        ? null
        : fixture.expected === "syntax"
          ? { Err: { message: "synthetic compile diagnostic" } }
          : { Ok: { code: "synthetic complete result", errors: [], warnings: [] } },
    };
  });
  return {
    schema: "vize.native-script-facts-observation.v1",
    observations,
    cache: cacheNames.map((name, index) => ({
      name,
      passed: true,
      fullPrograms: Array.from(
        { length: index === 0 ? 16 : 1 },
        () => "synthetic full cache snapshot",
      ),
    })),
    typeWorld: syntheticTypeWorld(),
  };
}
function syntheticTypeWorld(): Record<string, unknown>[] {
  return typeWorldNames.map((name) => ({
    name,
    rootModule: "root",
    sharedBeforeMutation: true,
    initialLookup: name === "incomplete" ? "Unknown(synthetic)" : "Found(synthetic)",
    retainedDeclaration: "Some(TypeDeclaration { synthetic })",
    modules: ["api", "barrel", "duplicate", "root"].map((name) => ({
      name,
      complete: true,
      declarations: [],
      unsupportedDeclarations: [],
      unsupportedContracts: [],
      imports: [],
      exports: [],
      starExports: "[]",
      directImports: [],
    })),
    queries: typeQueryNames.map((query, index) => ({
      name: query,
      fullLookup:
        name === "mutable-facade" && index === 0 ? "Unknown(synthetic)" : "Found(synthetic)",
      fullDeclaration: null,
      unknownContract: null,
    })),
    imports: [
      ["api", "PrivateName"],
      ["api", "Events"],
      ["missing", "Missing"],
      ["api", "Unbound"],
    ].map(([specifier, name]) => ({ specifier, name, fullLookup: "Unknown(synthetic)" })),
    properties: typePropertyExpressions.map((expression) => ({
      expression,
      fullResult: "ScopedTypeProperties { synthetic }",
    })),
    events: typeEventExpressions.map((expression) => ({
      expression,
      fullResult: "ScopedTypeEvents { synthetic }",
    })),
  }));
}
function changedObservation(
  mutate: (report: Record<string, unknown>) => void,
): Record<string, unknown> {
  const result = syntheticObservation();
  mutate(result);
  return result;
}
function rows(report: Record<string, unknown>, name: string): unknown[] {
  const value = report[name];
  assert.ok(Array.isArray(value));
  return value;
}
function harness(names: readonly string[]): Uint8Array {
  return Buffer.from(
    `running ${names.length} tests\n${names.map((name) => `test ${name} ... ok`).join("\n")}\n\ntest result: ok. ${names.length} passed; 0 failed; 0 ignored; 0 measured; 17 filtered out; finished in 0.00s\n`,
  );
}
test("the frozen correctness plan pins both source histories and all positive identities", () => {
  verifyPlan();
  assert.equal(commands("baseline").flatMap((row) => row.tests).length, 59);
  assert.equal(commands("candidate").flatMap((row) => row.tests).length, 71);
  assert.equal(validateObservation(syntheticObservation()).cases, 48);
});
test("child environment preserves HOME and excludes ambient wrappers, corpus and profile mutations", () => {
  const env = childEnvironment(
    {
      HOME: "/home/native",
      PATH: "/bin",
      RUSTFLAGS: "unsafe",
      RUSTC_WRAPPER: "wrapper",
      VIZE_SCRIPT_QUERY_INPUTS: "wrong",
      CARGO_PROFILE_CI_OPT_LEVEL: "3",
      CARGO_TARGET_DIR: "stale",
    },
    "/fresh",
  );
  assert.equal(env.HOME, "/home/native");
  assert.equal(env.CARGO_TARGET_DIR, "/fresh");
  assert.equal(env.CARGO_BUILD_JOBS, "2");
  for (const name of [
    "RUSTFLAGS",
    "RUSTC_WRAPPER",
    "VIZE_SCRIPT_QUERY_INPUTS",
    "CARGO_PROFILE_CI_OPT_LEVEL",
  ])
    assert.equal(Object.hasOwn(env, name), false);
  assert.throws(() => childEnvironment({ PATH: "/bin" }));
});
test("the shared work deadline reserves process-group drain and rejects lingering descendants", () => {
  assert.deepEqual(supervisionPlan(1_900_000, 100_000), [
    "--signal=TERM",
    "--kill-after=10s",
    "1788s",
  ]);
  for (const deadline of [100_000, 112_000, 1_900_001, Number.NaN])
    assert.throws(() => supervisionPlan(deadline, 100_000));
  validateSupervision({
    exitCode: 0,
    signal: null,
    spawnError: null,
    groupFinalization: { forcedCleanup: false, drained: true },
  });
  for (const group of [
    { forcedCleanup: true, drained: true },
    { forcedCleanup: false, drained: false },
    null,
  ])
    assert.throws(() =>
      validateSupervision({
        exitCode: 0,
        signal: null,
        spawnError: null,
        groupFinalization: group,
      }),
    );
  assert.throws(() =>
    validateSupervision({
      exitCode: 124,
      signal: null,
      spawnError: null,
      groupFinalization: { forcedCleanup: false, drained: true },
    }),
  );
});
test("nonzero exits, signals and spawn failures cannot receive native observation credit", () => {
  requireExit({ exitCode: 0, signal: null, spawnError: null });
  for (const status of [
    { exitCode: 1, signal: null, spawnError: null },
    { exitCode: 0, signal: "SIGTERM", spawnError: null },
    { exitCode: 0, signal: null, spawnError: "failed" },
    {},
  ])
    assert.throws(() => requireExit(status));
});
test("raw JSON decoding rejects malformed UTF-8, BOM, truncation and trailing payload", () => {
  for (const bytes of [
    Buffer.from([0xff]),
    Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]),
    Buffer.from('{"schema":'),
    Buffer.from("{}{}"),
  ])
    assert.throws(() => json(bytes));
  assert.equal(utf8(Buffer.from("帧")), "帧");
});
test("every selected test name and count is required, including the eight moved custody cases", () => {
  const command = commands("candidate")[0];
  assert.notEqual(command, undefined);
  if (command === undefined) throw new Error("missing frozen command");
  validateHarness(harness(command.tests), command.tests);
  for (const output of [
    Buffer.from(
      "running 0 tests\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;\n",
    ),
    harness(command.tests.slice(1)),
    Buffer.from(utf8(harness(command.tests)).replace(" ... ok", " ... ignored")),
    Buffer.concat([harness(command.tests), harness(command.tests)]),
    Buffer.from(utf8(harness(command.tests)).replace("0 failed", "1 failed")),
  ])
    assert.throws(() => validateHarness(output, command.tests));
});
test("whole world results require ordered positive lookups, mutable facade state and every original fact test", () => {
  const worlds = syntheticTypeWorld();
  assert.deepEqual(validateTypeWorld(worlds), {
    typeWorlds: 8,
    typeLookups: 64,
    typeImportLookups: 32,
    typeProperties: 64,
    typeEvents: 24,
  });
  for (const key of ["queries", "imports", "properties", "events", "modules"]) {
    const changed = syntheticTypeWorld();
    const first = changed[0];
    if (first === undefined) throw new Error("missing synthetic world");
    first[key] = [];
    assert.throws(() => validateTypeWorld(changed));
  }
  const stale = syntheticTypeWorld();
  const mutated = stale.find((row) => row.name === "mutable-facade");
  if (mutated === undefined) throw new Error("missing mutation world");
  const query = record(rows(mutated, "queries")[0], "first mutated query");
  query.fullLookup = "Found(stale)";
  assert.throws(() => validateTypeWorld(stale));
  const command = commands("candidate").find((row) => row.id === "original-type-contracts");
  if (command === undefined) throw new Error("missing original facts command");
  assert.equal(command.tests.length, 7);
  validateHarness(harness(command.tests), command.tests);
  assert.throws(() => validateHarness(harness(command.tests.slice(0, 6)), command.tests));
  const changed = syntheticObservation();
  const first = record(rows(changed, "typeWorld")[0], "first world");
  record(rows(first, "properties")[0], "first property").fullResult =
    "ScopedTypeProperties { different whole result }";
  assert.throws(() =>
    requireFullObservationEquality(
      Buffer.from(JSON.stringify(syntheticObservation())),
      Buffer.from(JSON.stringify(changed)),
    ),
  );
});
test("all fixture outcomes, original ranges, full diagnostics and native cache snapshots are mandatory", () => {
  const mutations: ((report: Record<string, unknown>) => void)[] = [
    (report) => rows(report, "observations").pop(),
    (report) => rows(report, "observations").reverse(),
    (report) => {
      record(rows(report, "observations")[0], "first").source = "different";
    },
    (report) => {
      const program = record(
        rows(record(rows(report, "observations")[0], "first"), "programs")[0],
        "program",
      );
      program.start = 0;
    },
    (report) => {
      const program = record(
        rows(record(rows(report, "observations")[0], "first"), "programs")[0],
        "program",
      );
      program.fullDiagnostics = "";
    },
    (report) => {
      record(rows(report, "cache")[0], "cache").passed = false;
    },
    (report) => rows(report, "cache").pop(),
    (report) => {
      record(rows(report, "cache")[0], "cache").fullPrograms = [];
    },
    (report) => {
      record(rows(report, "observations")[38], "syntax").expected = "complete";
    },
  ];
  for (const [index, mutation] of mutations.entries())
    assert.throws(() => validateObservation(changedObservation(mutation)), `mutation ${index}`);
});
function cargo(overrides: Record<string, unknown> = {}): Buffer {
  return Buffer.from(
    JSON.stringify({
      reason: "compiler-artifact",
      target: {
        name: "native_script_facts_observer",
        kind: ["example"],
        src_path: "/source/observer.rs",
      },
      executable: "/target/ci/examples/native_script_facts_observer",
      fresh: false,
      ...overrides,
    }) + '\n{"reason":"build-finished","success":true}\n',
  );
}
test("the actual fresh native artifact must name the exact injected source and copied executable", () => {
  const overlay = "/source/observer.rs",
    binary = "/target/ci/examples/native_script_facts_observer";
  buildArtifact(cargo(), overlay, binary);
  for (const bytes of [
    cargo({ fresh: true }),
    cargo({ executable: "/stale/binary" }),
    cargo({
      target: {
        name: "native_script_facts_observer",
        kind: ["example"],
        src_path: "/wrong/source.rs",
      },
    }),
    Buffer.from('{"reason":"build-finished","success":true}\n'),
    Buffer.concat([cargo(), cargo()]),
    Buffer.from(utf8(cargo()).replace('"success":true', '"success":false')),
    Buffer.from("not cargo JSON\n"),
  ])
    assert.throws(() => buildArtifact(bytes, overlay, binary));
});
test("whole native snapshots are compared beyond counters and include compiler maps and recovery text", () => {
  const baseline = Buffer.from(JSON.stringify(syntheticObservation()));
  requireFullObservationEquality(baseline, baseline);
  const changed = syntheticObservation();
  const first = record(rows(changed, "observations")[0], "first");
  const program = record(rows(first, "programs")[0], "Program");
  program.fullProgram = "different complete Program dump";
  validateObservation(changed);
  assert.throws(() =>
    requireFullObservationEquality(baseline, Buffer.from(JSON.stringify(changed))),
  );
  const compiled = syntheticObservation();
  const result = record(record(rows(compiled, "observations")[0], "first").compile, "compile");
  record(result.Ok, "compiled result").map = { mappings: "different complete source map" };
  validateObservation(compiled);
  assert.throws(() =>
    requireFullObservationEquality(baseline, Buffer.from(JSON.stringify(compiled))),
  );
});
test("all four contexts require full locked resolution and the owning Creusot wrapper patch", () => {
  assert.equal(metadataContexts.length, 4);
  for (const command of metadataCommands()) {
    assert.equal(command.argv.includes("--locked"), true);
    assert.equal(command.argv.includes("--no-deps"), false);
    assert.equal(
      command.argv.includes('patch.crates-io.creusot-std.path="@creusot-std"'),
      command.id === "creusot",
    );
  }
  const expected = 203;
  function metadata(): Record<string, unknown> {
    const packages = Array.from({ length: expected }, (_, index) => ({
      id: `package-${index}`,
      name: index === 0 ? "pin-project-lite" : `package-${index}`,
      version: index === 0 ? "0.2.19" : "0.0.0",
    }));
    return {
      version: 1,
      packages,
      workspace_members: ["package-1"],
      resolve: { nodes: packages.map((row) => ({ id: row.id })) },
    };
  }
  assert.equal(validateMetadata(metadata(), expected).resolverNodes, expected);
  for (const mutate of [
    (value: Record<string, unknown>) => {
      value.resolve = null;
    },
    (value: Record<string, unknown>) => {
      rows(value, "packages").pop();
    },
    (value: Record<string, unknown>) => {
      record(rows(value, "packages")[0], "pin").version = "0.2.17";
    },
    (value: Record<string, unknown>) => {
      value.workspace_members = [];
    },
    (value: Record<string, unknown>) => {
      rows(record(value.resolve, "resolve"), "nodes").pop();
    },
    (value: Record<string, unknown>) => {
      record(rows(record(value.resolve, "resolve"), "nodes")[0], "node").id = "foreign";
    },
  ]) {
    const value = metadata();
    mutate(value);
    assert.throws(() => validateMetadata(value, expected));
  }
});
