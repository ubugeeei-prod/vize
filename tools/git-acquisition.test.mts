/** Pure synthetic controls: no filesystem observation, process, fetch, build or measurement. */
import assert from "node:assert/strict";
import test from "node:test";
import { buildEnvironment } from "./cargo.mts";
import { AGGREGATE_BUDGET_MS, COMMAND_BUDGET_MS, INSPECTION_ENV } from "./build-preflight-runtime.mts";
import { buildPreflightEnvironment, captureInheritedHome, validateGitAcquisition, validateGitBinaryAfter } from "./git-acquisition.mts";
import type { GitAcquisition, InheritedHome } from "./git-acquisition.mts";
import { record, sha256 } from "./guards.mts";

const cwd = "/tmp/l3-owner-correctness";
const homes: InheritedHome[] = [{ kind: "absent" }, { kind: "present", value: "" }, { kind: "present", value: "/home/runner" }];
function header(): string {
  const bytes = Buffer.alloc(64); Buffer.from([127, 69, 76, 70, 2, 1, 1]).copy(bytes);
  bytes.writeUInt16LE(3, 16); bytes.writeUInt16LE(62, 18); bytes.writeUInt32LE(1, 20); bytes.writeUInt16LE(64, 52);
  return bytes.toString("hex");
}
function fixture(home: InheritedHome = { kind: "present", value: "/home/runner" }): GitAcquisition {
  return { schema: "vize.l3-owner-git-acquisition.v1", scope: "build-and-metadata-only", inherited_home: home,
    transport: { CARGO_NET_GIT_FETCH_WITH_CLI: "true", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, path_env: "/usr/bin:/bin",
    binary: { selected_path: "/usr/bin/git", realpath: "/usr/bin/git", kind: "regular-file", mode: 0o755, bytes: 1000, sha256: sha256("synthetic Git binary"), elf_header_hex: header() },
    version_stdout: "git version 2.43.0\n" };
}
function receipt(): Record<string, unknown> {
  return { argv: ["/usr/bin/git", "--version"], env: { ...INSPECTION_ENV }, cwd, status: { code: 0, signal: null, error: null },
    pid: 1234, timeout_ms: COMMAND_BUDGET_MS, kill_signal: "SIGKILL", remaining_budget_ms: AGGREGATE_BUDGET_MS - 100,
    stdout: "git version 2.43.0\n", stderr: "", capture_refusal: null };
}
function changed(change: (row: Record<string, unknown>) => void): Record<string, unknown> {
  const row = record(structuredClone(fixture())); change(row); return row;
}

test("HOME capture distinguishes absent, empty and inherited exact bytes without mutation", () => {
  assert.deepEqual(captureInheritedHome({}), homes[0]); assert.deepEqual(captureInheritedHome({ HOME: "" }), homes[1]);
  const env = Object.freeze({ HOME: "relative/home with spaces", OTHER: "untouched" });
  assert.deepEqual(captureInheritedHome(env), { kind: "present", value: "relative/home with spaces" });
  assert.deepEqual(env, { HOME: "relative/home with spaces", OTHER: "untouched" });
  assert.throws(() => captureInheritedHome({ HOME: undefined }), /HOME value/);
});
test("only preflight build/metadata environment adds the fixed transport, existing jobs2 and exact optional HOME", () => {
  const base = buildEnvironment("/cargo", "/rustc"), frozenBase = { ...base };
  for (const home of homes) {
    const env = buildPreflightEnvironment("/cargo", "/rustc", home);
    assert.deepEqual(env, { ...base, CARGO_BUILD_JOBS: "2", CARGO_NET_GIT_FETCH_WITH_CLI: "true", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
      ...(home.kind === "present" ? { HOME: home.value } : {}) });
    assert.equal(Object.hasOwn(env, "HOME"), home.kind === "present");
  }
  assert.deepEqual(base, frozenBase); assert.equal(Object.hasOwn(buildEnvironment("/cargo", "/rustc"), "HOME"), false);
  assert.equal(Object.hasOwn(buildEnvironment("/cargo", "/rustc"), "CARGO_NET_GIT_FETCH_WITH_CLI"), false);
});
test("closed acquisition accepts all three HOME states and genuine-shaped version command only", () => {
  for (const home of homes) assert.deepEqual(validateGitAcquisition(fixture(home), receipt(), cwd), fixture(home));
});
test("transport, system/global config, PATH and unknown acquisition keys refuse", () => {
  const changes: readonly (readonly [string, string])[] = [["CARGO_NET_GIT_FETCH_WITH_CLI", "false"], ["GIT_CONFIG_NOSYSTEM", "0"], ["GIT_CONFIG_GLOBAL", "/home/runner/.gitconfig"]];
  for (const [key, value] of changes) {
    assert.throws(() => validateGitAcquisition(changed(row => { record(row.transport)[key] = value; }), receipt(), cwd), /transport/);
  }
  assert.throws(() => validateGitAcquisition(changed(row => { record(row.transport).HOME = "/fake"; }), receipt(), cwd), /transport/);
  assert.throws(() => validateGitAcquisition(changed(row => { row.path_env = "/usr/local/bin:/usr/bin:/bin"; }), receipt(), cwd), /scope\/PATH/);
  assert.throws(() => validateGitAcquisition(changed(row => { row.approved = true; }), receipt(), cwd), /missing\/unknown/);
});
test("HOME payloads cannot normalize missing values, empty presence or extra absent values", () => {
  for (const home of [{ kind: "present" }, { kind: "absent", value: "" }, { kind: "present", value: null }, { kind: "unset" }, { kind: "present", value: "a\0b" }]) {
    assert.throws(() => validateGitAcquisition(changed(row => { row.inherited_home = home; }), receipt(), cwd), /HOME/);
  }
});
test("version failures, capture refusal and command/environment/working-directory changes refuse", () => {
  for (const status of [{ code: 1, signal: null, error: null }, { code: null, signal: "SIGKILL", error: "ETIMEDOUT" }]) {
    const row = receipt(); row.status = status; row.stdout = "partial"; assert.throws(() => validateGitAcquisition(fixture(), row, cwd), /completion failed/);
  }
  for (const change of [
    (row: Record<string, unknown>) => { row.capture_refusal = "invalid UTF8"; },
    (row: Record<string, unknown>) => { row.argv = ["/bin/git", "--version"]; },
    (row: Record<string, unknown>) => { record(row.env).HOME = "/fake"; },
    (row: Record<string, unknown>) => { row.cwd = "/other"; },
    (row: Record<string, unknown>) => { row.stdout = "git version 2.44.0\n"; },
    (row: Record<string, unknown>) => { row.stderr = "unexpected warning\n"; },
    (row: Record<string, unknown>) => { row.timeout_ms = COMMAND_BUDGET_MS + 1; },
    (row: Record<string, unknown>) => { row.remaining_budget_ms = AGGREGATE_BUDGET_MS + 1; },
  ]) { const row = receipt(); change(row); assert.throws(() => validateGitAcquisition(fixture(), row, cwd)); }
  assert.throws(() => validateGitAcquisition(changed(row => { row.version_stdout = "fabricated\n"; }), receipt(), cwd), /version line/);
});
test("Git identity requires exact first PATH regular owner, executable mode and full ELF64 LE x64 header", () => {
  const changes: readonly (readonly [string, unknown])[] = [["selected_path", "/bin/git"], ["realpath", "/fake/git"], ["kind", "symlink"], ["mode", 0o644], ["bytes", 64], ["sha256", "bad"], ["elf_header_hex", "7f454c46"]];
  for (const [key, value] of changes) {
    assert.throws(() => validateGitAcquisition(changed(row => { record(row.binary)[key] = value; }), receipt(), cwd));
  }
  const headerChanges: readonly (readonly [number, number])[] = [[4, 1], [5, 2], [18, 183], [20, 0], [52, 0]];
  for (const [offset, value] of headerChanges) {
    const bytes = Buffer.from(header(), "hex"); bytes[offset] = value;
    assert.throws(() => validateGitAcquisition(changed(row => { record(row.binary).elf_header_hex = bytes.toString("hex"); }), receipt(), cwd), /ELF64/);
  }
});
test("after receipt preserves every binary identity field and refuses changed/extra evidence", () => {
  const before = fixture(), after = { schema: "vize.l3-owner-git-acquisition-after.v1", binary: before.binary };
  assert.deepEqual(validateGitBinaryAfter(after, before), after);
  const changes: readonly (readonly [string, unknown])[] = [["sha256", sha256("changed Git")], ["bytes", 1001], ["mode", 0o775]];
  for (const [key, value] of changes) {
    const row = record(structuredClone(after)); record(row.binary)[key] = value;
    assert.throws(() => validateGitBinaryAfter(row, before), /unchanged/);
  }
  assert.throws(() => validateGitBinaryAfter({ ...after, ignored: true }, before), /missing\/unknown/);
});
