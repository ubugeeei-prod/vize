import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { nativeWalkCommand, retainNativeWalkFailure } from "./support/canonical-native-walk-failure.ts";

function record(value: unknown): asserts value is Record<string, unknown> { assert(value !== null && typeof value === "object" && !Array.isArray(value)); }

const artifactRoot = "target/differential/canonical-native-walk-failures";
for (const copyFailure of [false, true]) {
  await test(`first native-walk error retains raw custody${copyFailure ? " when fixture copy fails" : " before cleanup"}`, (context) => {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "native-walk-custody-control-"));
    const label = `unit-custody-${copyFailure ? "copy-error" : "exact-bytes"}`;
    const original = Object.assign(new Error("authored first failure"), { code: "ELOOP", actual: ["unaltered"], expected: ["other"], stdout: Buffer.from([0xff, 0]) });
    const vector = Buffer.from("a.vue\0alias/a.vue\0");
    fs.writeFileSync(path.join(temporary, "a.vue"), Buffer.from([0x3c, 0xff, 0x3e]));
    fs.symlinkSync(".", path.join(temporary, "ancestor"));
    const state = { label, temporary, root: temporary, vectors: [{ name: "original-native-vector", bytes: vector }], raw: { physical: [{ authoredControl: true }], metadata: [{ error: { code: "ELOOP" } }], files: [], rejected: [], successfulFollows: 0 } };
    fs.mkdirSync(artifactRoot, { recursive: true });
    const before = new Set(fs.readdirSync(artifactRoot));
    try {
      // No compiler/native product runs: these host controls explicitly stub identity probes.
      context.mock.method(childProcess, "spawnSync", (...args: unknown[]) => {
        const options = args[2]; record(options);
        const stdio = options.stdio; assert(Array.isArray(stdio));
        const fd: unknown = stdio[1]; assert.equal(typeof fd, "number"); assert(typeof fd === "number");
        fs.writeSync(fd, "authored identity stub; no product execution\n");
        return { pid: 0, output: [null, null, null], stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), status: 0, signal: null, error: undefined };
      });
      if (copyFailure) context.mock.method(fs, "cpSync", () => { throw new Error("authored copy failure"); });
      syncBuiltinESMExports();
      if (copyFailure)
        assert.throws(() => retainNativeWalkFailure(state, original), (error) => error instanceof AggregateError && error.errors[0] === original && error.cause === original);
      else retainNativeWalkFailure(state, original);
      const added = fs.readdirSync(artifactRoot).filter((entry) => !before.has(entry));
      assert.equal(added.length, 1);
      const name = added[0]; assert(name);
      const directory = path.join(artifactRoot, name);
      const first: unknown = JSON.parse(fs.readFileSync(path.join(directory, "first-error.json"), "utf8")); record(first);
      assert.equal(first.message, original.message); assert.equal(first.stack, original.stack);
      assert.equal(first.code, "ELOOP"); assert.deepEqual(first.actual, original.actual);
      assert.deepEqual(fs.readFileSync(path.join(directory, "original-native-vector.nul")), vector);
      assert.deepEqual(fs.readFileSync(path.join(directory, "failed-command.stdout.bin")), original.stdout);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, "observation.json"), "utf8")), state.raw);
      if (!copyFailure) {
        assert.deepEqual(fs.readFileSync(path.join(directory, "actual-temporary/a.vue")), Buffer.from([0x3c, 0xff, 0x3e]));
        assert.equal(fs.readlinkSync(path.join(directory, "actual-temporary/ancestor")), ".");
      }
      assert.ok(fs.existsSync(path.join(directory, "members.json")));
    } finally {
      context.mock.restoreAll(); syncBuiltinESMExports();
      fs.rmSync(temporary, { recursive: true, force: true });
      for (const entry of fs.readdirSync(artifactRoot).filter((entry) => !before.has(entry))) fs.rmSync(path.join(artifactRoot, entry), { recursive: true, force: true });
    }
  });
}

await test("synchronous command raw descriptors preserve binary streams and original nonzero status", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "native-walk-command-control-"));
  try {
    for (const status of [0, 17]) {
      const prefix = path.join(temporary, String(status));
      const execute = () => nativeWalkCommand(process.execPath, ["-e", `process.stdout.write(Buffer.from([255,0]));process.stderr.write(Buffer.from([254]));process.exitCode=${status}`], prefix);
      if (status === 0) assert.deepEqual(execute(), Buffer.from([255, 0]));
      else assert.throws(execute, (error: unknown) => error instanceof Error && "status" in error && error.status === 17 && "signal" in error && error.signal === null);
      assert.deepEqual(fs.readFileSync(prefix + ".stdout.bin"), Buffer.from([255, 0]));
      assert.deepEqual(fs.readFileSync(prefix + ".stderr.bin"), Buffer.from([254]));
      const receipt: unknown = JSON.parse(fs.readFileSync(prefix + ".process.json", "utf8")); record(receipt);
      assert.equal(receipt.status, status); assert.equal(receipt.signal, null);
    }
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});
