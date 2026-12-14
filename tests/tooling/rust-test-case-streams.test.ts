import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

type Frame = { stream: "stdout" | "stderr"; bytes: number[] };
const frame = (stream: Frame["stream"], bytes: string | Buffer): Frame => ({
  stream,
  bytes: [...Buffer.from(bytes)],
});
const child = `
  import { setTimeout } from 'node:timers/promises';
  const frames = JSON.parse(process.env.VIZE_RUST_STREAM_FRAMES);
  for (const { stream, bytes } of frames) {
    await new Promise((resolve, reject) => process[stream].write(Buffer.from(bytes),
      error => error ? reject(error) : resolve()));
    await setTimeout(30);
  }
  process.exitCode = Number(process.env.VIZE_RUST_STREAM_STATUS);
`;

const bridge = `
  import { runRustCaseCommand } from ${JSON.stringify(new URL("../../tools/support/compat/github/rust-test-cases.ts", import.meta.url).href)};
  process.exitCode = await runRustCaseCommand({
    command: [process.execPath, '--input-type=module', '-e', process.env.VIZE_RUST_STREAM_PROGRAM],
    packages: ['vize'], label: 'Native Rust stream fixture',
    output: process.env.VIZE_RUST_STREAM_PACKET,
  });
`;

function capture(frames: Frame[], exit = 0) {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-rust-case-streams-"));
  try {
    const output = path.join(directory, "cases.json");
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", bridge], {
      env: {
        ...process.env,
        TEST_CASES_JOB: "Rust stream fixture",
        GITHUB_RUN_ATTEMPT: "1",
        VIZE_RUST_STREAM_FRAMES: JSON.stringify(frames),
        VIZE_RUST_STREAM_STATUS: String(exit),
        VIZE_RUST_STREAM_PROGRAM: child,
        VIZE_RUST_STREAM_PACKET: output,
      },
    });
    assert.ifError(result.error);
    for (const stream of ["stdout", "stderr"] as const)
      assert.deepEqual(
        result[stream],
        Buffer.concat(
          frames
            .filter((frame) => frame.stream === stream)
            .map((frame) => Buffer.from(frame.bytes)),
        ),
        `complete ${stream} forwarding`,
      );
    const packet = JSON.parse(readFileSync(output, "utf8"));
    assert.equal(packet.job, "Rust stream fixture");
    assert.equal(packet.attempt, 1);
    return { status: result.status, cases: packet.cases };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("interleaved stderr cannot erase a split stdout libtest record", async () => {
  const name =
    "check_flow_depth_isolation_cli::all_prior_else_if_conditions_narrow_every_prop_of_siblings_in_the_final_branch";
  const result = await capture([
    frame("stdout", "running 2 tests\ntest first_case ... ok\ntest " + name + " ... "),
    frame("stderr", "native checker progress on the separate error stream\n"),
    frame("stdout", "ok\n\ntest result: ok. 2 passed; 0 failed; 0 ignored;\n"),
  ]);
  assert.equal(result.status, 0);
  assert.deepEqual(
    result.cases,
    ["first_case", name].map((name) => ({
      path: "crates/vize",
      name: "Native Rust stream fixture › " + name,
      outcome: "passed",
    })),
  );
});

test("each stream retains multibyte names split across separate data events", async () => {
  const stdout = Buffer.from("test module::値_é ... ok\n");
  const stderr = Buffer.from("test error_stream::境界 ... ignored\n");
  const left = stdout.indexOf(Buffer.from("値")) + 1;
  const right = stderr.indexOf(Buffer.from("境")) + 1;
  const result = await capture([
    frame("stdout", stdout.subarray(0, left)),
    frame("stderr", stderr.subarray(0, right)),
    frame("stdout", stdout.subarray(left)),
    frame("stderr", stderr.subarray(right)),
  ]);
  assert.equal(result.status, 0);
  assert.deepEqual(result.cases, [
    { path: "crates/vize", name: "Native Rust stream fixture › module::値_é", outcome: "passed" },
    {
      path: "crates/vize",
      name: "Native Rust stream fixture › error_stream::境界",
      outcome: "skipped",
    },
  ]);
});

test("nonzero child completion remains failed beside a passing captured record", async () => {
  const result = await capture([frame("stdout", "test first_case ... ok\n")], 17);
  assert.equal(result.status, 17);
  assert.deepEqual(result.cases, [
    { path: "crates/vize", name: "Native Rust stream fixture › first_case", outcome: "passed" },
    {
      path: "crates/vize",
      name: "Native Rust stream fixture › command completion",
      outcome: "failed",
    },
  ]);
});
