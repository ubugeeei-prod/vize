import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { captureProcess } from "./capture-process.ts";
import { compilerInputs, noCompilerOverrides, sha } from "./contract.ts";
import { protocolText, requireUtf8, scanFile } from "./stream-output.ts";
import type { Source } from "./contract.ts";
export function save(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
export function image(path: string) {
  const bytes = readFileSync(path);
  return { path, bytes: bytes.length, sha256: sha(bytes) };
}
export function requiredBackend(path: string, expected: string): string {
  const physical = realpathSync(path);
  assert(statSync(physical).mode & 0o111);
  assert.equal(image(physical).sha256, expected);
  return physical;
}
export function git(root: string, args: string[]): Buffer {
  return execFileSync("git", ["-C", root, ...args], { maxBuffer: 24 * 1024 * 1024 });
}
export function sourceProof(root: string, source: Source, out: string, retain: boolean): void {
  assert.equal(git(root, ["rev-parse", "HEAD"]).toString().trim(), source.source);
  assert.equal(git(root, ["rev-parse", "HEAD^{tree}"]).toString().trim(), source.tree);
  assert.equal(git(root, ["status", "--porcelain", "--untracked-files=no"]).length, 0);
  for (const row of source.files) {
    const bytes = git(root, ["show", `HEAD:${row.path}`]);
    assert.equal(sha(bytes), row.sha256, row.path);
    assert.equal(sha(readFileSync(join(root, row.path))), row.sha256, row.path);
    if (retain) {
      const dest = join(out, "source", row.path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes, { flag: "wx" });
    }
  }
}
export function retainElf(path: string, out: string, ownedRoot?: string) {
  const physical = realpathSync(path);
  if (ownedRoot) {
    const rel = relative(realpathSync(ownedRoot), physical);
    assert(rel && rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel));
  }
  const before = statSync(physical, { bigint: true });
  assert(before.mode & 0o111n);
  const bytes = readFileSync(physical),
    after = statSync(physical, { bigint: true });
  assert.equal(before.mtimeNs, after.mtimeNs);
  assert.equal(BigInt(bytes.length), before.size);
  assert.equal(bytes.subarray(0, 6).toString("hex"), "7f454c460201");
  assert.equal(bytes.readUInt16LE(18), 62);
  mkdirSync(dirname(out), { recursive: true });
  copyFileSync(physical, out);
  chmodSync(out, 0o755);
  assert.equal(image(out).sha256, sha(bytes));
  return { original: physical, retained: image(out) };
}
export function cleanEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (/^(?:INSTA_|VIZE_TEST_|CORSA_PATH)/u.test(key)) delete env[key];
  return {
    ...env,
    RUSTUP_TOOLCHAIN: "1.100.0",
    CARGO_TERM_COLOR: "never",
    CARGO_INCREMENTAL: "0",
    ...extra,
  };
}
export function context(outArg: string, source: string, env: NodeJS.ProcessEnv) {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const out = resolve(outArg);
  assert(!existsSync(out));
  mkdirSync(out, { recursive: true });
  const deadline = Number(process.env.PRODUCT_DIAGNOSTIC_DEADLINE_MS);
  assert(Number.isSafeInteger(deadline) && deadline > Date.now());
  const compiler = compilerInputs(env);
  save(
    join(out, "compiler-environment.json"),
    compiler.map(({ name, value }) => ({
      name,
      value:
        value === null
          ? null
          : { bytes: Buffer.byteLength(value), sha256: sha(value), refused: true },
    })),
  );
  noCompilerOverrides(compiler);
  async function capture(
    label: string,
    executable: string,
    args: string[],
    cap: number,
    cwd = source,
  ) {
    const remaining = deadline - Date.now();
    assert(remaining > 5_000, "absolute work deadline reached; partial evidence retained");
    const stdout = join(out, `${label}.stdout`),
      stderr = join(out, `${label}.stderr`);
    const result = await captureProcess(executable, args, {
      cwd,
      env,
      stdout,
      stderr,
      timeout: Math.min(cap, remaining - 5_000),
    });
    const environment = Object.fromEntries(
      [
        "RUSTUP_TOOLCHAIN",
        "CARGO_TERM_COLOR",
        "CARGO_INCREMENTAL",
        "CARGO_BUILD_JOBS",
        "CARGO_TARGET_DIR",
        "RUSTFLAGS",
        "CARGO_ENCODED_RUSTFLAGS",
        "RUSTC_WRAPPER",
        "RUSTC_WORKSPACE_WRAPPER",
        "CORSA_PATH",
        "VIZE_TEST_TSGO_PATH",
        "VIZE_TEST_REQUIRE_TSGO",
        "VIZE_TEST_DISABLE_TSGO",
        "INSTA_UPDATE",
      ].map((key) => [key, env[key] ?? null]),
    );
    const status = {
      executable,
      args,
      cwd,
      deadline,
      environment,
      ...result,
      stdout: { path: stdout },
      stderr: { path: stderr },
    };
    // Persist status/owned-group custody BEFORE any output scan can refuse.
    save(join(out, `${label}.exit.json`), status);
    assert.equal(result.directClosed, true);
    assert.equal(result.cleanup.confirmed, true);
    assert.equal(result.cleanup.error, null);
    const outputs = {
      stdout: await scanFile(stdout, deadline - 5_000),
      stderr: await scanFile(stderr, deadline - 5_000),
    };
    save(join(out, `${label}.process.json`), { ...status, ...outputs });
    assert.equal(result.error, null);
    assert.equal(result.cleanup.residualAtClose, false);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, `child refused; exact raw stderr retained at ${stderr}`);
    requireUtf8(outputs.stdout);
    requireUtf8(outputs.stderr);
    return outputs;
  }
  async function run(label: string, executable: string, args: string[], cap: number, cwd = source) {
    const outputs = await capture(label, executable, args, cap, cwd);
    return { stdout: protocolText(outputs.stdout), stderr: protocolText(outputs.stderr) };
  }
  return { out, run, runRaw: capture };
}
