/** Untimed semantic adapter only. Every measured shipping launch remains direct ELF. */
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isControlWitness, object, readJson } from "./schema.ts";
import { assertNormalArtifact, type NormalArtifact } from "./scoped-status.ts";
import { packet } from "./cache-campaign-packet.ts";
import { assertNativeWitnesses, SAFE_ENV_KEYS } from "./invoke.ts";
import { PRODUCER, type ReusedCli, bindReusedNormalArtifact } from "./reuse-producer.ts";
import { sha, type Side } from "./types.ts";

export const ADAPTER_SHA = "90611eac9eb7bc8852593d4237bf62471f1d27c47c266d28b454e944c55ede17";
export const QUALIFIER_SHA = "47ebd81909aa3b92ff5024f2108e5523b4599bcdcbb72483bba5d7e7e418bc95";
export const QUALIFICATION_IDS = [
  "baseline-full",
  "script-invalid",
  "script-repaired",
  "templateProp-invalid",
  "templateProp-repaired",
  "templateEvent-invalid",
  "templateEvent-repaired",
  "componentProp-invalid",
  "componentProp-repaired",
  "full-corpus-invalid",
] as const;
export function assertProxySequence(names: string[], complete = false): void {
  assert(names.length <= QUALIFICATION_IDS.length);
  assert.deepEqual(
    [...names].sort(),
    Array.from({ length: names.length }, (_, index) => String(index).padStart(2, "0")),
  );
  if (complete) assert.equal(names.length, QUALIFICATION_IDS.length);
}
type Binding = {
  normal: NormalArtifact;
  owner: string;
  adapter: string;
  qualifier: string;
  producerZipSha256: string;
};
function write(file: string, value: unknown): void {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
function pins(binding: Binding): void {
  assertNormalArtifact(binding.normal);
  assert.equal(binding.producerZipSha256, PRODUCER.zipSha256);
  assert.equal(sha(readFileSync(binding.adapter)), ADAPTER_SHA);
  assert.equal(sha(readFileSync(binding.qualifier)), QUALIFIER_SHA);
}
export function createQualificationProxy(side: Side, row: ReusedCli, owner: string): string {
  assert.equal(existsSync(owner), false, "new untimed proxy owner");
  mkdirSync(path.join(owner, "calls"), { recursive: true });
  const binding: Binding = {
    normal: bindReusedNormalArtifact(side, row),
    owner: path.resolve(owner),
    adapter: path.resolve(".qualification/execute-native.ts"),
    qualifier: path.resolve("tools/benchmarks/scripts/pr-performance-observation-check.ts"),
    producerZipSha256: PRODUCER.zipSha256,
  };
  pins(binding);
  write(path.join(owner, "binding.json"), binding);
  const launcher = path.join(owner, "launcher.ts");
  assert(!process.execPath.includes("\n") && !process.execPath.includes(" "));
  writeFileSync(
    launcher,
    `#!${process.execPath}\nimport { runQualificationProxy } from ${JSON.stringify(pathToFileURL(path.resolve(".qualification/qualify-proxy.ts")).href)};\nawait runQualificationProxy(${JSON.stringify(binding)});\n`,
  );
  chmodSync(launcher, 0o555);
  return path.resolve(launcher);
}
export async function runQualificationProxy(binding: Binding): Promise<void> {
  pins(binding);
  const cliInfo = lstatSync(binding.normal.path);
  assert(cliInfo.isFile() && !cliInfo.isSymbolicLink());
  assert.equal(cliInfo.mode & 0o777, 0o555);
  assert.equal(cliInfo.size, binding.normal.bytes);
  assert.equal(
    sha(readFileSync(binding.normal.path)),
    binding.normal.sha256,
    "stop before native launch on differing ELF bytes",
  );
  const names = readdirSync(path.join(binding.owner, "calls"));
  assertProxySequence(names);
  assert(names.length < QUALIFICATION_IDS.length);
  const index = names.length,
    call = path.join(binding.owner, "calls", String(index).padStart(2, "0"));
  mkdirSync(call);
  const witness = path.join(call, "native-cache");
  const args = process.argv.slice(2),
    originalArgv = process.argv;
  const allowed = new Set<string>([...SAFE_ENV_KEYS, "VIZE_CANON_CACHE_ROOT"]);
  for (const key of Object.keys(process.env))
    assert(allowed.has(key), `unexpected proxy environment key: ${key}`);
  write(path.join(call, "started.json"), {
    purpose: "untimed integrity only; wrapper RSS/time never product latency",
    index,
    id: QUALIFICATION_IDS[index],
    binding,
    native: { binary: binding.normal.path, args, cwd: process.cwd(), env: process.env },
    startedAt: new Date().toISOString(),
    completed: false,
  });
  let failure: string | null = null;
  try {
    process.argv = [process.execPath, binding.adapter, binding.normal.path, witness, ...args];
    // The pinned existing adapter performs exactly one native call and saves Buffers/cache bytes
    // before forwarding them to the unchanged common helper and its cache cleanup.
    await import(pathToFileURL(binding.adapter).href);
    const stdout = readFileSync(path.join(witness, "stdout.bin")),
      stderr = readFileSync(path.join(witness, "stderr.bin"));
    const decode = new TextDecoder("utf-8", { fatal: true });
    decode.decode(stdout);
    decode.decode(stderr);
    const report = packet(stdout);
    assert.equal(stderr.length, 0);
    const captured = readJson(path.join(witness, "cache-witness.json"), isControlWitness);
    assert.equal(captured.cliBefore, binding.normal.sha256);
    assert.equal(captured.cliAfter, binding.normal.sha256);
    assert.deepEqual(captured.child, {
      status: report.errorCount > 0 ? 1 : 0,
      signal: null,
      error: null,
    });
    if (index === 0 || index === 9) {
      assert.equal(report.fileCount, index === 0 ? 1001 : 1002);
      assertNativeWitnesses("required-positive-check", captured.files);
    }
  } catch (error: unknown) {
    failure = error instanceof Error ? (error.stack ?? error.message) : String(error);
  } finally {
    process.argv = originalArgv;
    write(path.join(call, "terminal.json"), {
      id: QUALIFICATION_IDS[index],
      completed: failure === null,
      error: failure,
      nativeCalls: existsSync(path.join(witness, "cache-witness.json")) ? 1 : null,
      wrapperMetricsAuthority: "integrity only; excluded from all shipping measurements",
    });
  }
  assert.equal(failure, null);
}
export function verifyQualificationProxy(
  owner: string,
  qualifierOut: string,
  launcher: string,
  row: ReusedCli,
): void {
  const calls = readdirSync(path.join(owner, "calls")).sort();
  assertProxySequence(calls, true);
  for (const [index, name] of calls.entries()) {
    const call = path.join(owner, "calls", name),
      id = QUALIFICATION_IDS[index];
    assert(id);
    const started: unknown = JSON.parse(readFileSync(path.join(call, "started.json"), "utf8"));
    const terminal: unknown = JSON.parse(readFileSync(path.join(call, "terminal.json"), "utf8"));
    const outer: unknown = JSON.parse(
      readFileSync(path.join(qualifierOut, "raw", id, "invocation.json"), "utf8"),
    );
    const native: unknown = JSON.parse(
      readFileSync(path.join(call, "native-cache/cache-witness.json"), "utf8"),
    );
    assert(
      object(started) &&
        object(started.native) &&
        object(terminal) &&
        object(outer) &&
        object(outer.command) &&
        object(native),
    );
    assert.equal(terminal.completed, true);
    assert.equal(terminal.error, null);
    assert.equal(terminal.nativeCalls, 1);
    assert.equal(started.id, id);
    assert.equal(started.native.binary, row.cli.path);
    assert.equal(outer.command.executable, launcher);
    assert.deepEqual(started.native.args, outer.command.args);
    assert.deepEqual(native.args, outer.command.args);
    assert.equal(started.native.cwd, outer.command.cwd);
    assert.deepEqual(started.native.env, outer.command.env);
    assert.equal(native.cliBefore, row.cli.sha256);
    assert.equal(native.cliAfter, row.cli.sha256);
    const witness = path.join(call, "native-cache");
    for (const stream of ["stdout", "stderr"]) {
      const bytes = readFileSync(path.join(witness, `${stream}.bin`));
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      assert.equal(
        text,
        readFileSync(path.join(qualifierOut, "raw", id, `${stream}.txt`), "utf8"),
        "full native bytes reconcile with original helper strings",
      );
    }
    assert(Array.isArray(native.files));
    for (const file of native.files) {
      assert(
        object(file) &&
          typeof file.root === "string" &&
          typeof file.path === "string" &&
          typeof file.sha256 === "string" &&
          typeof file.bytes === "number",
      );
      assert(["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR"].includes(file.root));
      assert(!path.isAbsolute(file.path) && !file.path.split("/").includes(".."));
      const bytes = readFileSync(path.join(witness, "cache-files", file.root, file.path));
      assert.equal(bytes.length, file.bytes);
      assert.equal(sha(bytes), file.sha256);
    }
  }
  write(path.join(owner, "complete.json"), {
    nativeCalls: 10,
    measuredNativeCalls: 0,
    helperSha256: QUALIFIER_SHA,
    adapterSha256: ADAPTER_SHA,
    fullNativeByteReconciliation: true,
    allActualNativeCacheBytesRetained: true,
    wrapperMetricsAuthority: "integrity only",
    producerZipSha256: PRODUCER.zipSha256,
  });
}
