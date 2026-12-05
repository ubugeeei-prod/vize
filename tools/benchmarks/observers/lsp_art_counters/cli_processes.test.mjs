import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { sha } from "./common.mjs";
import { validateCliTopology, stableCliTopology, liveCliTopology, sampleNativeDescendants, waitForRecordedExits } from "./cli_processes.mjs";

const cli = { path: "/fixture/cli", bytes: 3, sha256: sha(Buffer.from("cli")) };
const native = { path: "/fixture/go", bytes: 2, sha256: sha(Buffer.from("go")) };
const backendSha = sha(Buffer.from("backend"));
const controlledEnv = { SHELL: "/bin/bash", LOGNAME: "fixture", HOME: "/fixture/home", LANG: "C.UTF-8", USER: "fixture", PATH: "/bin", CORSA_PATH: native.path };
// Conditional on pinned Ubuntu dash/wrapper/3.22 source authority. These are
// expected naturally inherited observations, never injected guest variables.
const wrapperExtras = { PWD: "/fixture/wrapper-start", LD_LIBRARY_PATH: "/usr/lib/debug", GLIBCPP_FORCE_NEW: "1", GLIBCXX_FORCE_NEW: "1", LD_PRELOAD: "" };
const expectedEnv = { ...controlledEnv, ...wrapperExtras };
const envBytes = (env) => Buffer.from(Object.entries(env).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  .map(([key, value]) => key + "=" + value + "\0").join(""));
function fixtureRow(pid, parent_pid, role) {
  const instrumented = ["cli", "fork-before-exec"].includes(role), image = instrumented ? cli : native;
  const environment = instrumented ? { HOME: "/fixture/home", VALGRIND_LIB: "/tool" } : expectedEnv;
  const args = instrumented ? ["/engine", cli.path, "lsp", "--stdio"]
    : role === "native-api" ? [native.path, "--api", "--async", "--cwd", "/absolute/project"]
      : [native.path, "--lsp", "--stdio"];
  const inode = instrumented ? "11" : "22";
  return {
    role, pid, parent_pid, start_ticks: String(pid * 10), cwd: "/fixture/repository",
    executable: instrumented ? "/engine" : native.path, executable_sha256: instrumented ? backendSha : native.sha256,
    argv_base64: Buffer.from(args.join("\0") + "\0").toString("base64"),
    environment_base64: envBytes(environment).toString("base64"), environment_sha256: sha(envBytes(environment)),
    guest: { ...image, inode, device: "8:1" },
    maps: "00004000-00005000 r-xp 00000000 08:01 " + inode + " " + image.path + "\n",
    mappings: [{ file: image.path, permissions: "r-xp", inode, device: "08:01" }],
  };
}
const boundary = () => [fixtureRow(101, 900, "cli"), fixtureRow(202, 101, "native-lsp")];
const validate = (rows) => validateCliTopology(rows, 101, cli, native, backendSha, expectedEnv);
function changedEnv(row, env) {
  row.environment_base64 = envBytes(env).toString("base64"); row.environment_sha256 = sha(envBytes(env));
}

test("normal native boundary binds actual Go exe, mapped inode/device and exact environment", () => {
  validate(boundary().reverse());
  for (const alter of [
    (r) => { r[1].executable_sha256 = backendSha; }, (r) => { r[1].executable = "/other/go"; },
    (r) => { r[1].mappings[0].inode = "999"; }, (r) => { r[1].mappings[0].device = "08:02"; },
    (r) => { r[1].parent_pid = 900; }, (r) => { changedEnv(r[1], { ...expectedEnv, GOGC: "off" }); },
    (r) => { r[1].argv_base64 = Buffer.from(native.path + "\0--api\0").toString("base64"); },
  ]) { const rows = boundary(); alter(rows); assert.throws(() => validate(rows)); }
  const rows = boundary();
  rows[1].environment_base64 = Buffer.concat([envBytes(expectedEnv), Buffer.from("PATH=/bin\0")]).toString("base64");
  assert.throws(() => validate(rows), /duplicate/u);
});
test("only the five exact source-bound wrapper observations extend the unchanged controlled environment", () => {
  const accepted = boundary(); validate(accepted);
  assert.equal(Object.keys(controlledEnv).length, 7); assert.equal(Object.keys(expectedEnv).length, 12);
  assert.notEqual(expectedEnv.PWD, accepted[1].cwd, "inherited startup PWD is not current native process cwd");
  assert.notEqual(expectedEnv.PWD, "/absolute/project", "inherited startup PWD is not the API project argument");
  const forbidden = [controlledEnv];
  for (const key of Object.keys(wrapperExtras)) {
    const missing = { ...expectedEnv }; delete missing[key]; forbidden.push(missing);
    forbidden.push({ ...expectedEnv, [key]: key === "LD_PRELOAD" ? "/tool/vgpreload_core-amd64-linux.so" : "wrong-exact-value" });
  }
  for (const [key, value] of Object.entries({ SHLVL: "1", _: "/unreviewed", VALGRIND_LIB: "/tool", GODEBUG: "asyncpreemptoff=1", GLIBC_TUNABLES: "glibc.pthread.stack_cache_size=0", UNREVIEWED: "" }))
    forbidden.push({ ...expectedEnv, [key]: value });
  for (const env of forbidden) {
    const rows = boundary(); changedEnv(rows[1], env);
    assert.throws(() => validate(rows), /exact native environment/u);
  }
  for (const key of Object.keys(wrapperExtras))
    assert.equal(Object.hasOwn(controlledEnv, key), false, "the passed guest environment remains unchanged");
});
test("boundary stability includes PID birth, parent, cwd, complete argv and canonical environment", () => {
  const before = boundary(); stableCliTopology(before, before.slice().reverse());
  for (const mutate of [
    (r) => { r[1].start_ticks = "9"; }, (r) => { r[1].parent_pid = 77; },
    (r) => { r[1].cwd = "/elsewhere"; }, (r) => { r[1].argv_base64 = "changed"; },
    (r) => { r[1].environment_sha256 = "changed"; }, (r) => { r[1].guest.inode = "23"; },
  ]) { const after = structuredClone(before); mutate(after); assert.throws(() => stableCliTopology(before, after)); }
});
function stat(row) {
  const fields = Array(20).fill("0"); fields[0] = "S"; fields[1] = String(row.parent_pid); fields[19] = row.start_ticks;
  return row.pid + " (synthetic) " + fields.join(" ");
}
function proc(t, rows, missing = null) {
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  const read = (file, encoding) => {
    if ([cli.path, native.path].includes(file)) return Buffer.from(file === cli.path ? "cli" : "go");
    const found = /^\/proc\/(\d+)\/(stat|exe|cmdline|environ|maps)$/u.exec(file);
    assert(found, "synthetic fixture refuses all real filesystem/process reads: " + file);
    const row = byPid.get(Number(found[1]));
    if (!row || missing === file) throw Object.assign(new Error("synthetic disappeared"), { code: "ENOENT" });
    const value = found[2] === "stat" ? stat(row) : found[2] === "maps" ? row.maps
      : found[2] === "cmdline" ? Buffer.from(row.argv_base64, "base64")
        : found[2] === "environ" ? Buffer.from(row.environment_base64, "base64")
          : Buffer.from(row.executable_sha256 === backendSha ? "backend" : row.executable === native.path ? "go" : "wrong");
    return encoding ? Buffer.from(value).toString(encoding) : Buffer.from(value);
  };
  t.mock.method(fs, "readdirSync", (file) => { assert.equal(file, "/proc"); return rows.map((row) => String(row.pid)); });
  t.mock.method(fs, "readFileSync", read);
  t.mock.method(fs, "realpathSync", (file) => {
    if ([cli.path, native.path].includes(file)) return file;
    const found = /^\/proc\/(\d+)\/(exe|cwd)$/u.exec(file); assert(found);
    const row = byPid.get(Number(found[1])); assert(row); return found[2] === "exe" ? row.executable : row.cwd;
  });
  t.mock.method(fs, "lstatSync", (file) => {
    assert([cli.path, native.path].includes(file)); return { ino: file === cli.path ? 11n : 22n, dev: 2049n, size: file === cli.path ? 3n : 2n, isFile: () => true, isSymbolicLink: () => false };
  });
}
test("finite synthetic census authenticates native LSP/API and labels pre-exec fork separately", (t) => {
  const rows = [...boundary(), fixtureRow(303, 202, "native-api"), fixtureRow(404, 101, "fork-before-exec")];
  proc(t, rows);
  const observed = sampleNativeDescendants(101, cli, native, backendSha, expectedEnv);
  assert.deepEqual(observed.rows.map((row) => row.role), ["native-lsp", "native-api", "fork-before-exec"]);
  assert.equal(observed.rows[1].cwd, "/fixture/repository");
  assert.notEqual(expectedEnv.PWD, observed.rows[1].cwd);
  assert.notEqual(expectedEnv.PWD, Buffer.from(observed.rows[1].argv_base64, "base64").toString().split("\0")[4]);
  assert.deepEqual(observed.errors, []); assert.deepEqual(observed.contradictions, []);
  assert(!observed.rows.some((row) => row.pid === 101));
  assert.equal(JSON.stringify(observed).includes('"type":"Buffer"'), false);
  assert.match(observed.scope, /not proof/u);
  assert.throws(() => liveCliTopology(101, cli, native, backendSha, expectedEnv), /exactly/u);
});
test("strict synthetic live boundary is independent of row order and unrelated PPID0 root", (t) => {
  proc(t, [fixtureRow(1, 0, "unknown"), ...boundary().reverse()]);
  assert.equal(liveCliTopology(101, cli, native, backendSha, expectedEnv).length, 2);
});
test("unclassified unrelated census races are retained without refusing an otherwise strict boundary", (t) => {
  proc(t, [...boundary(), fixtureRow(999, 900, "unknown")], "/proc/999/stat");
  let retained;
  assert.equal(liveCliTopology(101, cli, native, backendSha, expectedEnv, (row) => { retained = row; }).length, 2);
  assert.equal(retained.errors[0].pid, 999); assert.equal(retained.errors[0].phase, "census-stat");
  assert.equal(retained.census_candidates.length, 2);
  assert.match(retained.scope, /not proof/u);
});
test("a failing extra native boundary is persisted before topology refusal", (t) => {
  proc(t, [...boundary(), fixtureRow(303, 101, "native-api")]);
  let retained;
  assert.throws(() => liveCliTopology(101, cli, native, backendSha, expectedEnv, (row) => { retained = row; }), /exactly/u);
  assert.deepEqual(retained.rows.map((row) => row.role), ["cli", "native-lsp", "native-api"]);
});
test("known child census identities survive a missing root and are persisted before refusal", (t) => {
  proc(t, [fixtureRow(202, 101, "native-lsp")]);
  let retained;
  assert.throws(() => liveCliTopology(101, cli, native, backendSha, expectedEnv, (row) => { retained = row; }), /partial selected/u);
  assert.deepEqual(retained.rows, []);
  assert.deepEqual(retained.census_candidates, [{ pid: 202, parent_pid: 101, start_ticks: "2020" }]);
  assert.equal(retained.errors.at(-1).phase, "root-missing");
});
test("disappeared observations remain partial errors; wrong images/environment contradict", (t) => {
  const rows = boundary(); proc(t, rows, "/proc/202/cmdline");
  let result = sampleNativeDescendants(101, cli, native, backendSha, expectedEnv);
  assert.equal(result.errors[0].pid, 202); assert.equal(result.errors[0].start_ticks, "2020");
  assert.equal(result.contradictions.length, 0); assert.equal(result.rows[0].role, "unknown");
  t.mock.restoreAll();
  rows[1].executable = "/wrong"; proc(t, rows);
  result = sampleNativeDescendants(101, cli, native, backendSha, expectedEnv);
  assert.equal(result.contradictions.length, 1); assert.equal(result.rows[0].role, "unknown");
  t.mock.restoreAll();
  rows[1].executable = native.path; changedEnv(rows[1], { ...expectedEnv, GODEBUG: "asyncpreemptoff=1" });
  proc(t, rows);
  result = sampleNativeDescendants(101, cli, native, backendSha, expectedEnv);
  assert.equal(result.contradictions.length, 1); assert.equal(result.rows[0].role, "unknown");
});
test("native API attribution requires exact flags and an absolute project argument", (t) => {
  const rows = [boundary()[0], fixtureRow(303, 101, "native-api")];
  rows[1].argv_base64 = Buffer.from([native.path, "--api", "--async", "--cwd", "relative", ""].join("\0")).toString("base64");
  proc(t, rows);
  const result = sampleNativeDescendants(101, cli, native, backendSha, expectedEnv);
  assert.equal(result.contradictions.length, 1); assert.equal(result.rows[0].role, "unknown");
});
test("a root already gone returns an explicit partial snapshot, never universal credit", (t) => {
  proc(t, []);
  const result = sampleNativeDescendants(101, cli, native, backendSha, expectedEnv);
  assert.deepEqual(result.rows, []); assert.equal(result.errors[0].phase, "root-missing");
});
test("an actually observed fork-to-exec transition is a partial race, not a wrong-image verdict", (t) => {
  const rows = [boundary()[0], fixtureRow(202, 101, "fork-before-exec")]; proc(t, rows);
  const read = fs.readFileSync, realpath = fs.realpathSync;
  let executableReads = 0;
  t.mock.method(fs, "readFileSync", (file, encoding) => file === "/proc/202/maps" ? fixtureRow(202, 101, "native-lsp").maps : read(file, encoding));
  t.mock.method(fs, "realpathSync", (file) => file === "/proc/202/exe" && ++executableReads > 1 ? native.path : realpath(file));
  const result = sampleNativeDescendants(101, cli, native, backendSha, expectedEnv);
  assert.equal(result.errors.length, 1); assert.equal(result.contradictions.length, 0);
  assert.deepEqual(result.rows[0].observed_exec_transition, { before: "/engine", after: native.path });
  assert.equal(result.rows[0].role, "unknown");
});
test("exit verification shares one cap across identities and accepts only genuine retirement", async (t) => {
  let clock = 0;
  t.mock.method(Date, "now", () => clock++);
  t.mock.method(fs, "readFileSync", () => stat({ pid: 202, parent_pid: 101, start_ticks: "2020" }));
  await assert.rejects(waitForRecordedExits([
    { pid: 202, start_ticks: "2020" }, { pid: 303, start_ticks: "2020" }, { pid: 404, start_ticks: "2020" },
  ], 2), /single global/u);
  assert(clock <= 4, "one deadline, not a fresh budget per PID");
  t.mock.restoreAll();
  t.mock.method(fs, "readFileSync", () => { throw Object.assign(new Error("gone"), { code: "ESRCH" }); });
  assert.equal((await waitForRecordedExits([{ pid: 202, start_ticks: "2020" }], 0)).identities_verified, 1);
  t.mock.restoreAll();
  t.mock.method(fs, "readFileSync", () => stat({ pid: 202, parent_pid: 101, start_ticks: "9999" }));
  assert.equal((await waitForRecordedExits([{ pid: 202, start_ticks: "2020" }], 0)).identities_verified, 1);
  t.mock.restoreAll();
  t.mock.method(fs, "readFileSync", () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); });
  await assert.rejects(waitForRecordedExits([{ pid: 202, start_ticks: "2020" }], 0), /denied/u);
});
