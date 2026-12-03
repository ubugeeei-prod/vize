/** Pure admission counterexamples only; no child/native source-check authority. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { invocationSucceeded } from "../../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { packet } from "../../tools/benchmarks/scripts/tsrx-cli-packet.ts";
import { controlInvocationSucceeded } from "../../tools/benchmarks/scripts/tsrx-observation/control-outcome.ts";

const cleanPacket = {
  files: [{ file: "App.vue", diagnostics: [] }],
  programs: [
    { root: ".", tsconfig: "tsconfig.json", compilerOptions: { strict: true }, files: ["App.vue"] },
  ],
  errorCount: 0,
  warningCount: 0,
  fileCount: 1,
};
function observation(
  status: number | null,
  stderr: string,
  error: string | null = null,
  signal: NodeJS.Signals | null = null,
) {
  return {
    stdout: JSON.stringify(cleanPacket),
    stderr,
    receipt: {
      startedAt: "synthetic",
      finishedAt: "synthetic",
      command: { executable: "synthetic", args: [], cwd: "synthetic", env: {} },
      supervisor: { executable: "synthetic", args: [], timeoutMs: 1, processGroupTimeout: true },
      status,
      signal,
      error,
      wallMs: 0,
      maxRssBytes: null,
      rawDir: "synthetic",
      cache: {
        policy: "synthetic",
        root: "synthetic",
        cwdPhysical: "synthetic",
        emptyBefore: true,
        roots: {
          VIZE_CANON_CACHE_ROOT: "synthetic",
          XDG_CACHE_HOME: "synthetic",
          TMPDIR: "synthetic",
          TMP: "synthetic",
          TEMP: "synthetic",
        },
      },
    },
  };
}
test("a complete clean public packet plus stderr Error refuses the original and owned gates", () => {
  const run = observation(0, "Error: synthetic check initialization failed\n");
  assert.deepEqual(packet(run.stdout), cleanPacket);
  assert.equal(
    run.receipt.status === 0 || run.receipt.status === 1,
    true,
    "status alone admitted the preserved counterexample",
  );
  assert.equal(invocationSucceeded(run, true), false);
  assert.equal(controlInvocationSucceeded(run, true), false);
});
test("owned stderr guard preserves every fatal marker and multiline case from the shared predicate", () => {
  const markers = [
    "panicked at",
    "unrecognized option",
    "unrecognized subcommand",
    "unknown option",
    "unknown argument",
    "unexpected argument",
    "failed to start",
    "failed to spawn",
    "failed to load",
    "failed to resolve",
    "error loading",
    "invalid configuration",
    "error formatting",
    "format error",
    "file(s) had errors",
    "Error: synthetic",
    "prefix\nERROR: synthetic",
  ];
  for (const marker of markers)
    for (const status of [0, 1]) {
      const run = observation(status, marker);
      assert.equal(invocationSucceeded(run, true), false, marker);
      assert.equal(controlInvocationSucceeded(run, true), false, marker);
    }
});
test("owned control guard preserves benign stderr and the original allowOne distinction", () => {
  for (const stderr of [
    "",
    "warning: synthetic benign message",
    "prefix Error: appears inside a line",
  ]) {
    for (const status of [0, 1])
      for (const allowOne of [false, true]) {
        const run = observation(status, stderr);
        assert.equal(controlInvocationSucceeded(run, allowOne), invocationSucceeded(run, allowOne));
        assert.equal(controlInvocationSucceeded(run, allowOne), status === 0 || allowOne);
      }
  }
});
test("owned control guard preserves original failed spawn signal and nonaccepted exit refusals", () => {
  for (const run of [
    observation(null, ""),
    observation(2, ""),
    observation(0, "", "synthetic spawn error"),
    observation(0, "", null, "SIGTERM"),
  ]) {
    assert.equal(invocationSucceeded(run, true), false);
    assert.equal(controlInvocationSucceeded(run, true), false);
  }
});
