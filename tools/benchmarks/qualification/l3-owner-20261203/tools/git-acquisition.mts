/** Build/metadata acquisition custody only. Performance and guest environments stay unchanged. */
import { constants, accessSync, existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { buildEnvironment, completion } from "./cargo.mts";
import { AGGREGATE_BUDGET_MS, COMMAND_BUDGET_MS, INSPECTION_ENV, run, save } from "./build-preflight-runtime.mts";
import type { Budget } from "./build-preflight-runtime.mts";
import { equal, fields, hash, integer, record, requireThat, sha256, string, strings } from "./guards.mts";

export type InheritedHome = { kind: "absent" } | { kind: "present"; value: string };
interface GitTransport {
  CARGO_NET_GIT_FETCH_WITH_CLI: "true";
  GIT_CONFIG_NOSYSTEM: "1";
  GIT_CONFIG_GLOBAL: "/dev/null";
}
export interface GitBinaryIdentity {
  selected_path: "/usr/bin/git";
  realpath: "/usr/bin/git";
  kind: "regular-file";
  mode: number;
  bytes: number;
  sha256: string;
  elf_header_hex: string;
}
export interface GitAcquisition {
  schema: "vize.l3-owner-git-acquisition.v1";
  scope: "build-and-metadata-only";
  inherited_home: InheritedHome;
  transport: GitTransport;
  path_env: "/usr/bin:/bin";
  binary: GitBinaryIdentity;
  version_stdout: string;
}
export interface GitBinaryAfter {
  schema: "vize.l3-owner-git-acquisition-after.v1";
  binary: GitBinaryIdentity;
}

function transport(): GitTransport {
  return { CARGO_NET_GIT_FETCH_WITH_CLI: "true", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
}
function inheritedHome(value: unknown): InheritedHome {
  const row = record(value, "inherited HOME");
  if (row.kind === "absent") { fields(row, ["kind"], "absent inherited HOME"); return { kind: "absent" }; }
  equal(row.kind, "present", "inherited HOME kind"); fields(row, ["kind", "value"], "present inherited HOME");
  const home = string(row.value, "inherited HOME value", true);
  requireThat(home.isWellFormed() && !home.includes("\0"), "inherited HOME must retain a valid environment string");
  return { kind: "present", value: home };
}
export function captureInheritedHome(env: Readonly<Record<string, string | undefined>>): InheritedHome {
  return inheritedHome(Object.hasOwn(env, "HOME") ? { kind: "present", value: env.HOME } : { kind: "absent" });
}
export function buildPreflightEnvironment(cargoHome: string, rustcPath: string, home: InheritedHome): Record<string, string> {
  const captured = inheritedHome(home);
  return { ...buildEnvironment(cargoHome, rustcPath), CARGO_BUILD_JOBS: "2", ...transport(),
    ...(captured.kind === "present" ? { HOME: captured.value } : {}) };
}
function binaryIdentity(value: unknown): GitBinaryIdentity {
  const row = record(value, "Git binary identity");
  fields(row, ["selected_path", "realpath", "kind", "mode", "bytes", "sha256", "elf_header_hex"], "Git binary identity");
  equal([row.selected_path, row.realpath, row.kind], ["/usr/bin/git", "/usr/bin/git", "regular-file"], "actual first PATH Git regular owner");
  const mode = integer(row.mode, "Git permissions"), bytes = integer(row.bytes, "Git binary bytes", 65);
  requireThat(mode <= 0o7777 && (mode & 0o111) !== 0, "Git binary must be executable");
  const digest = hash(row.sha256, "Git binary SHA256"), header = string(row.elf_header_hex, "Git ELF header");
  requireThat(/^[a-f0-9]{128}$/u.test(header), "complete 64-byte Git ELF header required");
  const elf = Buffer.from(header, "hex");
  requireThat(elf.subarray(0, 7).equals(Buffer.from([127, 69, 76, 70, 2, 1, 1]))
    && (elf.readUInt16LE(16) === 2 || elf.readUInt16LE(16) === 3) && elf.readUInt16LE(18) === 62
    && elf.readUInt32LE(20) === 1 && elf.readUInt16LE(52) === 64, "actual Git Linux x86_64 ELF64 little-endian header required");
  return { selected_path: "/usr/bin/git", realpath: "/usr/bin/git", kind: "regular-file", mode, bytes, sha256: digest, elf_header_hex: header };
}
function snapshotGit(): GitBinaryIdentity {
  const selected = INSPECTION_ENV.PATH.split(":").map((directory) => join(directory, "git")).find((path) => {
    if (!existsSync(path)) return false;
    try { accessSync(path, constants.X_OK); return lstatSync(path).isFile() || lstatSync(path).isSymbolicLink(); }
    catch { return false; }
  });
  requireThat(selected === "/usr/bin/git", "actual first executable Git in frozen PATH must be /usr/bin/git");
  const before = lstatSync(selected), realpath = realpathSync(selected);
  requireThat(before.isFile() && !before.isSymbolicLink() && realpath === selected, "Git must be a real regular /usr/bin/git file");
  const bytes = readFileSync(selected), after = lstatSync(selected);
  requireThat(after.isFile() && !after.isSymbolicLink() && realpathSync(selected) === selected && before.size === bytes.length
    && before.dev === after.dev && before.ino === after.ino && before.size === after.size && before.mode === after.mode
    && before.mtimeMs === after.mtimeMs && before.ctimeMs === after.ctimeMs, "Git binary changed while recording custody");
  return binaryIdentity({ selected_path: selected, realpath, kind: "regular-file", mode: before.mode & 0o7777,
    bytes: bytes.length, sha256: sha256(bytes), elf_header_hex: bytes.subarray(0, 64).toString("hex") });
}
function acquisition(value: unknown): GitAcquisition {
  const row = record(value, "Git acquisition");
  fields(row, ["schema", "scope", "inherited_home", "transport", "path_env", "binary", "version_stdout"], "Git acquisition");
  equal([row.schema, row.scope, row.path_env], ["vize.l3-owner-git-acquisition.v1", "build-and-metadata-only", INSPECTION_ENV.PATH], "Git acquisition scope/PATH");
  equal(row.transport, transport(), "closed Git acquisition transport");
  const home = inheritedHome(row.inherited_home), binary = binaryIdentity(row.binary), version = string(row.version_stdout, "actual Git version stdout");
  requireThat(/^git version [0-9]+\.[0-9]+(?:\.[0-9A-Za-z]+)*(?:[-+][A-Za-z0-9.-]+)?\n$/u.test(version), "one actual Git version line required");
  return { schema: "vize.l3-owner-git-acquisition.v1", scope: "build-and-metadata-only", inherited_home: home,
    transport: transport(), path_env: "/usr/bin:/bin", binary, version_stdout: version };
}
/** The raw command validator at join separately authenticates OS intent/completion and stream bytes. */
export function validateGitAcquisition(value: unknown, versionReceipt: unknown, cwd: string): GitAcquisition {
  const receipt = record(versionReceipt, "Git version command");
  fields(receipt, ["argv", "env", "cwd", "status", "pid", "timeout_ms", "kill_signal", "remaining_budget_ms", "stdout", "stderr", "capture_refusal"], "Git version command");
  completion(receipt.status, "Git --version"); equal(receipt.capture_refusal, null, "Git version capture");
  const observed = acquisition(value);
  requireThat(isAbsolute(cwd), "absolute Git version cwd required");
  equal([strings(receipt.argv, "Git version argv"), receipt.env, receipt.cwd], [["/usr/bin/git", "--version"], INSPECTION_ENV, cwd], "actual Git version command/environment/cwd");
  integer(receipt.pid, "actual Git version PID", 1);
  requireThat(integer(receipt.timeout_ms, "Git version timeout", 1) <= COMMAND_BUDGET_MS
    && integer(receipt.remaining_budget_ms, "Git version remaining budget") <= AGGREGATE_BUDGET_MS, "Git version frozen lane budget");
  equal(receipt.kill_signal, "SIGKILL", "Git version hard timeout");
  equal([string(receipt.stdout, "Git version stdout", true), string(receipt.stderr, "Git version stderr", true)], [observed.version_stdout, ""], "actual Git version output");
  return observed;
}
/** Called only by the reviewed build controller, never by pure controls or performance code. */
export function observeGitAcquisition(home: InheritedHome, cwd: string, rawPrefix: string, budget: Budget): GitAcquisition {
  const captured = inheritedHome(home), binary = snapshotGit();
  save(`${rawPrefix}.binary-intent.json`, JSON.stringify({ schema: "vize.l3-owner-git-acquisition-intent.v1", scope: "build-and-metadata-only",
    inherited_home: captured, transport: transport(), path_env: INSPECTION_ENV.PATH, binary, argv: ["/usr/bin/git", "--version"], env: INSPECTION_ENV, cwd }));
  const receipt = run(["/usr/bin/git", "--version"], INSPECTION_ENV, cwd, rawPrefix, budget);
  return validateGitAcquisition({ schema: "vize.l3-owner-git-acquisition.v1", scope: "build-and-metadata-only", inherited_home: captured,
    transport: transport(), path_env: INSPECTION_ENV.PATH, binary, version_stdout: receipt.stdout }, receipt, cwd);
}
export function validateGitBinaryAfter(value: unknown, before: GitAcquisition): GitBinaryAfter {
  const initial = acquisition(before), row = record(value, "Git binary after");
  fields(row, ["schema", "binary"], "Git binary after"); equal(row.schema, "vize.l3-owner-git-acquisition-after.v1", "Git binary after schema");
  const binary = binaryIdentity(row.binary); equal(binary, initial.binary, "Git acquisition binary unchanged across lane");
  return { schema: "vize.l3-owner-git-acquisition-after.v1", binary };
}
export function verifyGitAcquisitionUnchanged(before: GitAcquisition): GitBinaryAfter {
  return validateGitBinaryAfter({ schema: "vize.l3-owner-git-acquisition-after.v1", binary: snapshotGit() }, before);
}
