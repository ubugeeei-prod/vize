/** Actual build/correctness custody helpers. No performance launcher or measurement helpers. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { canonical, equal, get, integer, relativePath, requireThat, sha256 } from "./guards.mts";
import { BUILD_ROOT, PACKAGE_ALIAS, completion } from "./cargo.mts";
import type { Build, Manifest } from "./manifest.mts";

export const AGGREGATE_BUDGET_MS = 2_100_000;
export const COMMAND_BUDGET_MS = 900_000;
export const TEXT_CAP = 16 * 1024 * 1024;
export const BUFFER_CAP = 64 * 1024 * 1024;
export const INSPECTION_ENV = Object.freeze({ PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" });
export interface SourcePaths { B: string; C: string; driver: string }
export function save(path: string, value: string | Uint8Array): void { writeFileSync(path, value, { flag: "wx" }); }
export function inside(root: string, path: string): string {
  relativePath(path, "pinned relative path"); const result = resolve(root, path);
  requireThat(result.startsWith(`${root}/`) && lstatSync(result).isFile() && realpathSync(result).startsWith(`${root}/`), "pinned physical file escaped owner"); return result;
}
export function verifyFiles(paths: SourcePaths, manifest: Manifest) {
  const files = manifest.files.map((pin) => {
    const root = pin.scope === "driver" ? paths.driver : pin.scope === "B" ? paths.B : paths.C;
    equal(sha256(readFileSync(inside(root, pin.path))), pin.sha256, `actual ${pin.scope}/${pin.path}`); return { scope: pin.scope, path: pin.path, sha256: pin.sha256 };
  });
  const actual = readdirSync(join(paths.driver, "tools")).filter((name) => name.endsWith(".mts")).map((name) => `tools/${name}`).sort();
  const pins = manifest.files.filter((pin) => pin.scope === "driver" && pin.role === "tool" && pin.path.startsWith("tools/") && pin.path.endsWith(".mts")).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  equal(actual, pins.map((pin) => pin.path), "complete actual preflight tool closure");
  return { files, tools_sha256: sha256(canonical(pins.map((pin) => ({ path: pin.path, sha256: pin.sha256 })))) };
}
export class Budget {
  readonly start: bigint;
  readonly clock: () => bigint;
  constructor(clock: () => bigint = () => process.hrtime.bigint()) { this.clock = clock; this.start = clock(); }
  remaining(): number { return AGGREGATE_BUDGET_MS - Number((this.clock() - this.start) / 1_000_000n); }
  timeout(): number { const left = this.remaining(); requireThat(left > 0, "aggregate build preflight budget exhausted"); return Math.min(COMMAND_BUDGET_MS, left); }
}
export function decode(stdout: Buffer, stderr: Buffer, cap = TEXT_CAP) {
  integer(cap, "decode cap", 1);
  if (stdout.length > cap || stderr.length > cap) return { stdout: "", stderr: "", refusal: "frozen decoded-stream cap exceeded; raw bytes retained" };
  const out = stdout.toString("utf8"), err = stderr.toString("utf8");
  if (!Buffer.from(out).equals(stdout) || !Buffer.from(err).equals(stderr)) return { stdout: "", stderr: "", refusal: "invalid UTF8; raw bytes retained" };
  return { stdout: out, stderr: err, refusal: null };
}
export function run(argv: string[], env: Record<string, string>, cwd: string, prefix: string, budget: Budget) {
  const remaining = budget.remaining(); requireThat(remaining > 0, "aggregate build preflight budget exhausted");
  const timeout = Math.min(COMMAND_BUDGET_MS, remaining); save(`${prefix}.intent.json`, JSON.stringify({ argv, env, cwd, timeout_ms: timeout, remaining_budget_ms: remaining, kill_signal: "SIGKILL", buffer_cap: BUFFER_CAP, decoded_stream_cap: TEXT_CAP }));
  const result = spawnSync(get(argv, 0, "executable"), argv.slice(1), { cwd, env, shell: false, stdio: ["ignore", "pipe", "pipe"], timeout, killSignal: "SIGKILL", maxBuffer: BUFFER_CAP });
  const stdout = result.stdout ?? Buffer.alloc(0), stderr = result.stderr ?? Buffer.alloc(0);
  save(`${prefix}.stdout`, stdout); save(`${prefix}.stderr`, stderr);
  const status = { code: result.status, signal: result.signal, error: result.error === undefined ? null : String(result.error) };
  const raw = { argv, env, cwd, status, pid: result.pid, timeout_ms: timeout, kill_signal: "SIGKILL", remaining_budget_ms: budget.remaining(), stdout: { bytes: stdout.length, sha256: sha256(stdout) }, stderr: { bytes: stderr.length, sha256: sha256(stderr) } };
  save(`${prefix}.completion.json`, JSON.stringify(raw));
  const decoded = decode(stdout, stderr), receipt = { ...raw, stdout: decoded.stdout, stderr: decoded.stderr, capture_refusal: decoded.refusal };
  save(`${prefix}.receipt.json`, JSON.stringify(receipt)); completion(status, prefix); requireThat(decoded.refusal === null, `raw capture refusal: ${decoded.refusal ?? ""}`);
  requireThat(budget.remaining() >= 0, "aggregate budget exceeded; raw outcome retained"); return receipt;
}
export interface IndexEntry { mode: "100644" | "100755" | "120000" | "160000"; oid: string; path: string }
export function gitBlob(bytes: Uint8Array): string { return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"); }
export function parseIndex(raw: string): IndexEntry[] {
  requireThat(raw.endsWith("\0"), "Git stage inventory needs final NUL"); const paths = new Set<string>();
  return raw.slice(0, -1).split("\0").map((line): IndexEntry => {
    const tab = line.indexOf("\t"); requireThat(tab > 0, "Git stage record missing path"); const header = line.slice(0, tab).split(" ");
    requireThat(header.length === 3 && header[2] === "0", "unmerged or malformed Git stage");
    const mode = header[0], oid = header[1], path = relativePath(line.slice(tab + 1), "Git path");
    requireThat(mode === "100644" || mode === "100755" || mode === "120000" || mode === "160000", "unknown Git tracked mode");
    requireThat(oid !== undefined && /^[a-f0-9]{40}$/u.test(oid) && !paths.has(path), "Git oid/path identity invalid"); paths.add(path); return { mode, oid, path };
  }).sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
}
export function sourceInventory(root: string, expected: string, tree: string, prefix: string, budget: Budget) {
  const git = (owner: string, args: string[], suffix: string) => run(["/usr/bin/git", "--no-optional-locks", "-C", owner, ...args], INSPECTION_ENV, owner, `${prefix}.${suffix}`, budget).stdout;
  equal(git(root, ["rev-parse", "HEAD"], "head"), `${expected}\n`, "physical source commit"); equal(git(root, ["rev-parse", "HEAD^{tree}"], "tree"), `${tree}\n`, "physical source tree");
  equal(git(root, ["status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none"], "status"), "", "immutable actual source");
  const index = parseIndex(git(root, ["ls-files", "--stage", "-z"], "index"));
  const files = index.map((entry, ordinal) => {
    const path = resolve(root, entry.path); requireThat(path.startsWith(`${root}/`), "tracked path escaped owner");
    if (entry.mode === "160000") {
      if (!existsSync(path)) return { ...entry, kind: "gitlink", state: "uninitialized-absent" };
      requireThat(lstatSync(path).isDirectory() && !lstatSync(path).isSymbolicLink(), "gitlink must be a real directory");
      if (!existsSync(join(path, ".git"))) { equal(readdirSync(path), [], "uninitialized gitlink must have no unowned payload"); return { ...entry, kind: "gitlink", state: "uninitialized-empty" }; }
      equal(git(path, ["rev-parse", "--show-toplevel"], `gitlink-${ordinal}-root`).trim(), realpathSync(path), "initialized gitlink owner");
      equal(git(path, ["rev-parse", "HEAD"], `gitlink-${ordinal}-head`), `${entry.oid}\n`, "initialized gitlink pinned commit");
      equal(git(path, ["status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none"], `gitlink-${ordinal}-status`), "", "initialized gitlink immutable");
      return { ...entry, kind: "gitlink", state: "initialized-clean" };
    }
    const stat = lstatSync(path);
    if (entry.mode === "120000") {
      requireThat(stat.isSymbolicLink(), "tracked symlink became another kind"); const bytes = readlinkSync(path, { encoding: "buffer" }); equal(gitBlob(bytes), entry.oid, "actual symlink Git blob matches pinned index"); return { ...entry, kind: "symlink", sha256: sha256(bytes) };
    }
    requireThat(stat.isFile() && !stat.isSymbolicLink(), "tracked ordinary file became another kind"); const bytes = readFileSync(path); equal(gitBlob(bytes), entry.oid, "actual physical Git blob matches pinned index"); return { ...entry, kind: "file", sha256: sha256(bytes) };
  });
  return { source: expected, tree, files, sha256: sha256(canonical(files)) };
}
export function elf(bytes: Buffer) {
  requireThat(bytes.length > 64 && bytes.subarray(0, 5).equals(Buffer.from([127, 69, 76, 70, 2])) && bytes[5] === 1 && bytes[18] === 62 && bytes[19] === 0, "actual Linux x86_64 ELF64 executable required");
  return { bytes: bytes.length, sha256: sha256(bytes) };
}
export function alias(path: string, owner: string): void {
  if (existsSync(path)) { requireThat(lstatSync(path).isSymbolicLink(), "refuse replacing non-alias"); unlinkSync(path); }
  symlinkSync(owner, path, "dir"); equal(realpathSync(path), owner, "source alias physical custody");
}
export function stage(paths: SourcePaths, manifest: Manifest, build: Build) {
  if (!existsSync(PACKAGE_ALIAS)) mkdirSync(PACKAGE_ALIAS);
  requireThat(lstatSync(PACKAGE_ALIAS).isDirectory() && !lstatSync(PACKAGE_ALIAS).isSymbolicLink(), "physical staged package required");
  const files = manifest.files.filter((pin) => pin.scope === "driver" && pin.role === "source" && pin.path.startsWith("src/")).map((pin) => {
    const target = join(PACKAGE_ALIAS, pin.path); mkdirSync(dirname(target), { recursive: true }); copyFileSync(inside(paths.driver, pin.path), target); equal(sha256(readFileSync(target)), pin.sha256, "staged Rust/assets source"); return { path: pin.path, sha256: pin.sha256 };
  });
  requireThat(files.some((pin) => pin.path === "src/validation.rs") && files.some((pin) => pin.path === "src/main.rs"), "actual validation Rust files must be frozen");
  for (const [original, destination] of [[build.manifest_path, "Cargo.toml"], [build.lock_path, "Cargo.lock"]]) {
    requireThat(original !== undefined && destination !== undefined, "staging pair absent"); copyFileSync(inside(paths.driver, original), join(PACKAGE_ALIAS, destination)); files.push({ path: destination, sha256: sha256(readFileSync(inside(paths.driver, original))) });
  }
  return files;
}
export function verifyStage(files: readonly { path: string; sha256: string }[]): void { for (const file of files) equal(sha256(readFileSync(join(PACKAGE_ALIAS, file.path))), file.sha256, "staged source/manifest/lock immutable"); }
export function retainBinary(path: string, destination: string) {
  const identity = elf(readFileSync(path)); requireThat(!existsSync(destination), "refuse stale retained binary"); copyFileSync(path, destination); chmodSync(destination, 0o555); equal(elf(readFileSync(destination)), identity, "retained actual binary custody"); return identity;
}
export function noAmbientCargo(cargoHome: string): void {
  for (const directory of ["/", "/tmp", BUILD_ROOT, PACKAGE_ALIAS, cargoHome]) for (const name of ["config", "config.toml"]) {
    const path = directory === cargoHome ? join(directory, name) : join(directory, ".cargo", name); requireThat(!existsSync(path), `unlisted Cargo config ${path}`);
  }
}
/** Called only after this exact recipe's copied ELF and positive validation are durable. */
export function removeCompletedTarget(build: Build, proof: { binary_sha256: string; validation_sha256: string; source_after_sha256: string; pins_after_sha256: string }, receipt: string): void {
  requireThat(build.target_dir === `${BUILD_ROOT}/targets/${build.id}` && realpathSync(build.target_dir) === build.target_dir && lstatSync(build.target_dir).isDirectory(), "completed target deletion escaped exact disposable owner");
  save(`${receipt}.intent.json`, JSON.stringify({ scope: "completed-disposable-target-only", target_dir: build.target_dir, proof }));
  rmSync(build.target_dir, { recursive: true, force: false }); save(`${receipt}.complete.json`, JSON.stringify({ target_dir: build.target_dir, removed: !existsSync(build.target_dir), proof }));
}
