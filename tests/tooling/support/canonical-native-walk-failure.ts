/** Failure custody only. This observer never authorizes a traversal. */
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface NativeWalkEvidence {
  label: string;
  temporary: string;
  root: string;
  vectors?: readonly { name: string; bytes: Uint8Array }[];
  commands?: readonly { executable: string; args: readonly string[] }[];
  nodes?: ReadonlyMap<string, unknown>;
  children?: ReadonlyMap<string, ReadonlySet<string>>;
  raw?: unknown;
}
interface Member { path: string; kind: "symlink" | "file"; bytes: number; sha256: string }
const sha = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
function field(value: unknown, name: string): unknown {
  return value !== null && typeof value === "object" ? Reflect.get(value, name) : undefined;
}
/** Keep direct command streams in the owned fixture even if its parent is killed. */
export function nativeWalkCommand(executable: string, args: readonly string[], prefix: string): Buffer {
  const stdout = fs.openSync(prefix + ".stdout.bin", "wx");
  let stderr: number;
  try { stderr = fs.openSync(prefix + ".stderr.bin", "wx"); }
  catch (error) { fs.closeSync(stdout); throw error; }
  let failure: unknown;
  try {
    fs.writeFileSync(prefix + ".started.json", JSON.stringify({ executable, args, observerPid: process.pid, startedAt: Date.now(), state: "running" }, null, 2) + "\n", { flag: "wx" });
    execFileSync(executable, args, { stdio: ["ignore", stdout, stderr] });
  }
  catch (error) { failure = error; }
  finally { fs.closeSync(stdout); fs.closeSync(stderr); }
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(prefix + ".stdout.bin");
    const errors = fs.readFileSync(prefix + ".stderr.bin");
    fs.writeFileSync(prefix + ".process.json", JSON.stringify({ executable, args,
      status: failure ? field(failure, "status") ?? null : 0, signal: failure ? field(failure, "signal") ?? null : null,
      error: failure ? errorRecord(failure) : null,
      stdout: { bytes: bytes.length, sha256: sha(bytes) }, stderr: { bytes: errors.length, sha256: sha(errors) },
    }, null, 2) + "\n", { flag: "wx" });
  } catch (captureError) {
    if (failure) throw new AggregateError([failure, captureError], "command and outcome retention failed", { cause: failure });
    throw captureError;
  }
  if (failure) throw failure;
  return bytes;
}
function errorRecord(error: unknown, seen = new Set<object>()): unknown {
  if (error === null || typeof error !== "object") return error;
  if (seen.has(error)) return { circular: true };
  seen.add(error);
  const result: Record<string, unknown> = {};
  for (const name of Object.getOwnPropertyNames(error)) {
    const value: unknown = Reflect.get(error, name);
    result[name] = Buffer.isBuffer(value)
      ? { bytes: value.length, sha256: sha(value), base64: value.toString("base64") }
      : value instanceof Error
        ? errorRecord(value, seen)
        : name === "errors" && Array.isArray(value)
          ? value.map((entry) => errorRecord(entry, seen))
          : value;
  }
  return result;
}

export function retainNativeWalkFailure(state: NativeWalkEvidence, originalError: unknown): string {
  const failures: { label: string; error: unknown }[] = [];
  const artifactRoot = "target/differential/canonical-native-walk-failures";
  fs.mkdirSync(artifactRoot, { recursive: true });
  const directory = fs.mkdtempSync(
    path.join(artifactRoot, `${state.label}-${process.pid}-`),
  );
  const save = (name: string, value: unknown): void =>
    fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
    });
  const attempt = (label: string, action: () => void): void => {
    try {
      action();
    } catch (error) {
      failures.push({ label, error: errorRecord(error) });
    }
  };
  // The exact first error precedes tool probes, copying or further validation.
  save("first-error.json", errorRecord(originalError));
  for (const name of ["stdout", "stderr"]) {
    const bytes = field(originalError, name);
    if (Buffer.isBuffer(bytes))
      attempt(`failed-command-${name}`, () =>
        fs.writeFileSync(path.join(directory, `failed-command.${name}.bin`), bytes, { flag: "wx" }),
      );
  }
  attempt("observation", () => save("observation.json", state.raw ?? null));
  attempt("graph", () =>
    save("committed-graph.json", {
      nodes: state.nodes ? [...state.nodes] : null,
      children: state.children ? [...state.children].map(([key, names]) => [key, [...names]]) : null,
    }),
  );
  for (const vector of state.vectors ?? [])
    attempt(vector.name, () => {
      fs.writeFileSync(path.join(directory, vector.name + ".nul"), vector.bytes, { flag: "wx" });
    });
  attempt("fixture-and-actual-collector", () =>
    fs.cpSync(state.temporary, path.join(directory, "actual-temporary"), {
      recursive: true,
      dereference: false,
      verbatimSymlinks: true,
      errorOnExist: true,
      force: false,
    }),
  );
  const files = [
    "tests/tooling/davinci-canonical-corpus-native-walk.test.mjs",
    "tests/tooling/support/canonical-native-walk-failure.ts",
    "tests/tooling/fixtures/canonical_corpus_collector_original.rs",
    "tests/davinci_test_support/src/corpus.rs",
    "tools/support/compat/github/canonical-corpus-native-walk.ts",
    "tools/support/compat/github/canonical-corpus-logical-walk.ts",
  ];
  for (const file of files)
    attempt(file, () => {
      const destination = path.join(directory, "owning-source", file);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(file, destination, fs.constants.COPYFILE_EXCL);
    });
  for (const file of ["/proc/version", "/proc/self/mountinfo", "/proc/self/status", "/proc/sys/kernel/random/boot_id"])
    if (process.platform === "linux")
      attempt(file, () =>
        fs.writeFileSync(path.join(directory, path.basename(file) + ".raw"), fs.readFileSync(file), {
          flag: "wx",
        }),
      );
  for (const [label, executable, args] of [
    ["rustc-version", "rustc", ["-vV"]],
    ["source-head", "git", ["rev-parse", "HEAD", "HEAD^{tree}"]],
    ["source-status", "git", ["status", "--porcelain=v1", "--untracked-files=all"]],
  ] as const)
    attempt(label, () => {
      const stdout = fs.openSync(path.join(directory, label + ".stdout.bin"), "wx");
      const stderr = fs.openSync(path.join(directory, label + ".stderr.bin"), "wx");
      let result: SpawnSyncReturns<Buffer> | undefined;
      try {
        result = spawnSync(executable, args, {
          stdio: ["ignore", stdout, stderr],
          timeout: 5000,
          killSignal: "SIGKILL",
        });
      } finally {
        fs.closeSync(stdout);
        fs.closeSync(stderr);
      }
      assert(result);
      save(label + ".process.json", {
        executable,
        args,
        status: result.status,
        signal: result.signal,
        error: result.error ? errorRecord(result.error) : null,
      });
    });
  attempt("identity", () =>
    save("identity.json", {
      label: state.label,
      case: process.env.VIZE_NATIVE_WALK_CASE ?? null,
      temporary: state.temporary,
      fixtureRoot: state.root,
      commands: state.commands ?? [],
      node: { path: process.execPath, version: process.version, sha256: sha(fs.readFileSync(process.execPath)) },
      host: { platform: process.platform, arch: process.arch, release: os.release(), version: os.version() },
      environment: Object.fromEntries(["RUSTUP_TOOLCHAIN", "PATH", "GITHUB_SHA", "VIZE_NATIVE_WALK_SOURCE_SHA", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"].map((key) => [key, process.env[key] ?? null])),
      qualification: false,
      observation: originalError === null ? "actual successful diagnostic observation before fixture cleanup" : "first failure retained before original fixture cleanup; no retry or rewritten data",
    }),
  );
  save("capture-errors.json", failures);
  const members: Member[] = [];
  const inventory = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) inventory(file);
      else {
        const bytes = entry.isSymbolicLink() ? fs.readlinkSync(file, { encoding: "buffer" }) : fs.readFileSync(file);
        members.push({ path: path.relative(directory, file), kind: entry.isSymbolicLink() ? "symlink" : "file", bytes: bytes.length, sha256: sha(bytes) });
      }
    }
  };
  inventory(directory);
  save("members.json", members);
  if (failures.length)
    throw new AggregateError(
      [originalError, ...failures.map((failure) => new Error(failure.label, { cause: failure.error }))],
      "native walk failed and failure evidence was incomplete",
      { cause: originalError },
    );
  return directory;
}
