import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire, stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import vm from "node:vm";

type FakeObservation = { start: () => void; finish: () => unknown };
type Result = {
  pid: number;
  status: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  error?: Error;
};
const source = fs.readFileSync(new URL("./support/vue-tsc-oracle.ts", import.meta.url), "utf8");

function oracle(result: Result, begin: () => FakeObservation) {
  const calls: unknown[][] = [];
  const providerCalls: unknown[][] = [];
  const observations: { argv: string[] }[] = [];
  const writes = new Map<string, string>();
  const body = stripTypeScriptTypes(source, { mode: "strip" })
    .replace(/^import[\s\S]*?;\n/gm, "")
    .replaceAll("export function ", "function ")
    .replaceAll(
      "import.meta.url",
      JSON.stringify("file:///capture-root/tests/tooling/support/vue-tsc-oracle.ts"),
    );
  const check = new vm.Script(body + "\nvueTscDiagnostics;").runInNewContext({
    assert,
    path,
    fileURLToPath,
    inspect,
    URL,
    process: { execPath: process.execPath, pid: process.pid, env: {} },
    createRequire: (() =>
      Object.assign(() => undefined, {
        resolve: () => "/provider/vue-tsc/package.json",
      })) as unknown as typeof createRequire,
    fs: {
      realpathSync: (file: string) => path.resolve(file),
      writeFileSync: (file: string, bytes: string) => writes.set(file, bytes),
    },
    vueTscProviderIdentity: (...args: unknown[]) => {
      providerCalls.push(args);
      return { authored: true };
    },
    beginVueTscProcessObservation: (config: { argv: string[] }) => {
      observations.push(config);
      return begin();
    },
    spawnSync: (...args: unknown[]) => {
      calls.push(args);
      return result;
    },
  }) as (directory: string, name?: string) => unknown;
  return { check, calls, providerCalls, observations, writes };
}

const success: Result = { pid: 200, status: 0, signal: null, stdout: "", stderr: "" };
const observers: (() => FakeObservation)[] = [
  () => {
    throw new Error("authored begin failure");
  },
  () => ({
    start() {
      throw new Error("authored start failure");
    },
    finish: () => ({ availability: "UNKNOWN" }),
  }),
  () => ({
    start() {},
    finish() {
      throw new Error("authored finish failure");
    },
  }),
  () => ({ start() {}, finish: () => ({ availability: "UNKNOWN", gap: "authored read failure" }) }),
];

test("reference V8 mode keeps command ownership and checker acceptance across observer gaps", () => {
  for (const begin of observers) {
    const value = oracle(success, begin);
    const argv = [
      "--single-threaded",
      "/provider/vue-tsc/bin/vue-tsc.js",
      "--noEmit",
      "--pretty",
      "false",
    ];
    assert.equal(JSON.stringify(value.check("/fixture", "authored-case")), "[]");
    assert.deepEqual(JSON.parse(JSON.stringify(value.calls)), [
      [process.execPath, argv, { cwd: "/fixture", encoding: "utf8", timeout: 60_000 }],
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(value.providerCalls)), [
      ["/provider/vue-tsc/bin/vue-tsc.js", "/fixture", argv],
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(value.observations[0].argv)), argv);
    const packet = JSON.parse(
      value.writes.get(
        "/capture-root/target/differential/fallthrough-listener-inputs/authored-case/vue-tsc-process.json",
      )!,
    );
    assert.deepEqual(packet.argv, argv);
    assert.equal(packet.status, 0);
    assert.equal(packet.observer.availability, "UNKNOWN");
  }
});

test("observer gaps keep status2 diagnostics exact and cannot turn checker failures into passes", () => {
  for (const begin of observers) {
    const diagnostic = oracle(
      { ...success, status: 2, stdout: "Probe.vue(2,3): error TS2322: authored\n" },
      begin,
    );
    assert.equal(
      JSON.stringify(diagnostic.check("/fixture", "authored-case")),
      JSON.stringify([{ file: "Probe.vue", line: 2, column: 3, code: 2322 }]),
    );
    const timeout = Object.assign(new Error("authored spawn timeout"), { code: "ETIMEDOUT" });
    assert.throws(
      () =>
        oracle({ ...success, status: null, signal: "SIGTERM", error: timeout }, begin).check(
          "/fixture",
          "authored-case",
        ),
      (error: unknown) => error instanceof assert.AssertionError && error.actual === timeout,
    );
    for (const result of [
      { ...success, status: 17 },
      { ...success, status: 2, stdout: "unparseable error TS2322: authored\n" },
      { ...success, status: 0, stdout: "Probe.vue(2,3): error TS2322: authored\n" },
    ])
      assert.throws(
        () => oracle(result, begin).check("/fixture", "authored-case"),
        assert.AssertionError,
      );
  }
});

test("unnamed reference calls never initialize the observer", () => {
  let calls = 0;
  const value = oracle(success, () => {
    calls++;
    throw new Error("must remain unused");
  });
  assert.equal(JSON.stringify(value.check("/fixture")), "[]");
  assert.equal(calls, 0);
  assert.equal(value.writes.size, 0);
});
