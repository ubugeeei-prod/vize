/** Raw/status/deadline controls only. No image, download, compiler or timing campaign. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { command, stdoutText } from "./command.ts";

test("nonzero child raw bytes and outcome precede fatal UTF8 interpretation", () => {
  const directory = mkdtempSync(join(tmpdir(), "jsx-replay-command-"));
  try {
    const result = command({
      argv: [
        process.execPath,
        "-e",
        "process.stdout.write(Buffer.from([255,0,10]));process.stderr.write('raw');process.exitCode=7",
      ],
      cwd: directory,
      raw: join(directory, "raw"),
      timeoutMs: 2000,
      deadlineMs: Date.now() + 20_000,
      env: {},
    });
    assert.equal(result.status, 7);
    assert.deepEqual(readFileSync(result.streams.stdout.file), Buffer.from([255, 0, 10]));
    assert.equal(JSON.parse(readFileSync(join(directory, "raw/outcome.json"), "utf8")).status, 7);
    assert.throws(() => stdoutText(result));
    assert.equal(
      JSON.parse(readFileSync(join(directory, "raw/streams.json"), "utf8")).stderr.bytes,
      3,
    );
  } finally {
    rmSync(directory, { recursive: true });
  }
});
test("late launch is refused before raw directory or child side effect", () => {
  const directory = mkdtempSync(join(tmpdir(), "jsx-replay-late-"));
  try {
    assert.throws(
      () =>
        command({
          argv: [process.execPath, "-e", "process.exit(91)"],
          cwd: directory,
          raw: join(directory, "raw"),
          timeoutMs: 2000,
          deadlineMs: Date.now() + 1000,
          env: {},
        }),
      /late child launch/u,
    );
  } finally {
    rmSync(directory, { recursive: true });
  }
});
test("bounded non-detached child timeout retains actual signal and raw files", () => {
  const directory = mkdtempSync(join(tmpdir(), "jsx-replay-timeout-"));
  try {
    const result = command({
      argv: [process.execPath, "-e", "setInterval(()=>{},1000)"],
      cwd: directory,
      raw: join(directory, "raw"),
      timeoutMs: 100,
      deadlineMs: Date.now() + 20_000,
      env: {},
    });
    assert.equal(result.status, null);
    assert.equal(result.signal, "SIGKILL");
    assert.equal(
      JSON.parse(readFileSync(join(directory, "raw/outcome.json"), "utf8")).detached,
      false,
    );
    assert.equal(readFileSync(result.streams.stdout.file).length, 0);
  } finally {
    rmSync(directory, { recursive: true });
  }
});
