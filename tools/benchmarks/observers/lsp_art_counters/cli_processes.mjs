import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha } from "./common.mjs";
import { statIdentity, decodeMappings } from "./processes.mjs";

const gone = (error) => ["ENOENT", "ESRCH"].includes(error.code);
const info = (error) => ({ code: error.code ?? null, error: String(error.stack ?? error), partial: true });
function utf8(bytes) {
  const text = bytes.toString("utf8");
  assert(Buffer.from(text).equals(bytes), "exact UTF8 process bytes required");
  return text;
}
function nulValues(bytes) {
  assert(bytes.length === 0 || bytes.at(-1) === 0, "complete NUL-delimited proc bytes");
  return bytes.length ? utf8(bytes.subarray(0, -1)).split("\0") : [];
}
function environment(bytes) {
  const rows = nulValues(bytes).map((entry) => {
    const at = entry.indexOf("=");
    assert(at > 0, "environment entry has a nonempty key and value separator");
    return [entry.slice(0, at), entry.slice(at + 1)];
  });
  assert.equal(new Set(rows.map(([key]) => key)).size, rows.length, "no duplicate environment keys");
  rows.sort((a, b) => Buffer.compare(Buffer.from(a[0]), Buffer.from(b[0])));
  return { rows, sha256: sha(Buffer.from(rows.map(([key, value]) => key + "=" + value + "\0").join(""))) };
}
function expectedEnvironment(env) {
  return environment(Buffer.from(Object.entries(env).map(([key, value]) => {
    assert(typeof value === "string" && !key.includes("=") && !key.includes("\0") && !value.includes("\0"));
    return key + "=" + value + "\0";
  }).join("")));
}
function device(number) {
  const value = BigInt(number);
  return [((value >> 8n) & 0xfffn) | ((value >> 32n) & 0xfffff000n),
    (value & 0xffn) | ((value >> 12n) & 0xffffff00n)].map((part) => part.toString(16)).join(":");
}
const canonicalDevice = (value) => value.split(":").map((part) => BigInt("0x" + part).toString(16)).join(":");
function command(row) { return nulValues(Buffer.from(row.argv_base64, "base64")); }
function assertEnvironment(row, expected = null) {
  const actual = environment(Buffer.from(row.environment_base64, "base64"));
  assert.equal(actual.sha256, row.environment_sha256);
  if (expected !== null) assert.deepEqual(actual.rows, expectedEnvironment(expected).rows, "exact native environment key/value byte set");
}
function assertGuest(row, guest) {
  assert.equal(row.guest.path, guest.path);
  assert.equal(row.guest.sha256, guest.sha256);
  assert.equal(row.guest.bytes, guest.bytes);
  assert.match(row.guest.inode, /^\d+$/u);
  assert(BigInt(row.guest.inode) > 0n);
  const maps = row.mappings.filter((mapping) => mapping.file === guest.path);
  assert(maps.length > 0 && maps.some((mapping) => mapping.permissions.includes("x")), "exact guest executable mapping");
  for (const mapping of maps) {
    assert.equal(mapping.inode, row.guest.inode, "mapped guest inode");
    assert.equal(canonicalDevice(mapping.device), canonicalDevice(row.guest.device), "mapped guest device");
  }
}
function assertCli(row, cli, backendSha) {
  assert.equal(row.executable_sha256, backendSha, "instrumented CLI uses the pinned backend");
  assertGuest(row, cli);
  const args = command(row), at = args.indexOf(cli.path);
  assert(at >= 0 && args.filter((arg) => arg === cli.path).length === 1);
  assert.deepEqual(args.slice(at), [cli.path, "lsp", "--stdio"]);
  assertEnvironment(row);
}
function assertNative(row, native, expectedEnv, api = false) {
  assert.equal(row.executable, native.path, "normal native /proc/exe is the actual Go image");
  assert.equal(row.executable_sha256, native.sha256);
  assertGuest(row, native);
  const args = command(row);
  if (api) {
    assert.equal(args.length, 5);
    assert.deepEqual(args.slice(0, 4), [native.path, "--api", "--async", "--cwd"]);
    assert(path.isAbsolute(args[4]), "API project argument is absolute; proc.cwd is independently observed");
  } else assert.deepEqual(args, [native.path, "--lsp", "--stdio"]);
  assertEnvironment(row, expectedEnv);
}
export function validateCliTopology(rows, rootPid, cli, native, backendSha, expectedEnv) {
  assert.equal(rows.length, 2, "boundary observes exactly root CLI and one direct native LSP");
  assert.equal(new Set(rows.map((row) => row.pid)).size, 2);
  const root = rows.find((row) => row.pid === rootPid), child = rows.find((row) => row.pid !== rootPid);
  assert(root && child);
  for (const row of rows) {
    assert(Number.isSafeInteger(row.pid) && row.pid > 0);
    assert(Number.isSafeInteger(row.parent_pid) && row.parent_pid > 0);
    assert.match(row.start_ticks, /^\d+$/u);
    assert(BigInt(row.start_ticks) > 0n && path.isAbsolute(row.cwd));
  }
  assert.equal(root.role, "cli");
  assert.equal(child.role, "native-lsp");
  assert.equal(child.parent_pid, rootPid);
  assertCli(root, cli, backendSha);
  assertNative(child, native, expectedEnv);
  return rows;
}
function census(rootPid) {
  const rows = [], errors = [];
  for (const name of fs.readdirSync("/proc")) {
    if (!/^\d+$/u.test(name)) continue;
    const pid = Number(name);
    try {
      const text = fs.readFileSync("/proc/" + name + "/stat", "utf8");
      // Linux init/kernel roots have PPID0 and cannot descend from a live
      // controller-spawned CLI. The unchanged positive-parent decoder is for
      // actual candidate descendants; no observation error is hidden here.
      if (pid !== rootPid && text.slice(text.lastIndexOf(")") + 2).trim().split(/\s+/u)[1] === "0") continue;
      rows.push({ pid, ...statIdentity(text) });
    }
    catch (error) { errors.push({ pid, phase: "census-stat", ...info(error) }); }
  }
  const selected = new Set([rootPid]);
  for (let changed = true; changed;) {
    changed = false;
    for (const row of rows) if (selected.has(row.parent_pid) && !selected.has(row.pid)) { selected.add(row.pid); changed = true; }
  }
  return { rows: rows.filter((row) => selected.has(row.pid)), errors };
}
function observe(identity, rootPid, cli, native, backendSha, expectedEnv) {
  const prefix = "/proc/" + identity.pid;
  const row = { ...identity, role: "unknown" };
  try {
    row.executable = fs.realpathSync(prefix + "/exe");
    row.executable_sha256 = sha(fs.readFileSync(prefix + "/exe"));
    row.argv_base64 = fs.readFileSync(prefix + "/cmdline").toString("base64");
    row.cwd = fs.realpathSync(prefix + "/cwd");
    row.environment_base64 = fs.readFileSync(prefix + "/environ").toString("base64");
    row.environment_sha256 = environment(Buffer.from(row.environment_base64, "base64")).sha256;
    row.maps = fs.readFileSync(prefix + "/maps", "utf8");
    row.mappings = decodeMappings(row.maps);
    const instrumented = row.executable_sha256 === backendSha;
    const guest = instrumented ? cli : native;
    assert.equal(fs.realpathSync(guest.path), guest.path, "physical guest path before observation");
    const before = fs.lstatSync(guest.path, { bigint: true });
    assert(before.isFile() && !before.isSymbolicLink(), "physical guest is a regular file");
    const bytes = fs.readFileSync(guest.path);
    const after = fs.lstatSync(guest.path, { bigint: true });
    assert(after.isFile() && !after.isSymbolicLink());
    assert.equal(fs.realpathSync(guest.path), guest.path, "physical guest path after observation");
    assert.equal(before.ino, after.ino); assert.equal(before.dev, after.dev); assert.equal(before.size, after.size);
    assert.equal(before.size, BigInt(bytes.length));
    row.guest = { path: guest.path, bytes: bytes.length, sha256: sha(bytes), inode: String(before.ino), device: device(before.dev) };
    if (instrumented) {
      assertCli(row, cli, backendSha);
      row.role = identity.pid === rootPid ? "cli" : "fork-before-exec";
    } else {
      const api = command(row)[1] === "--api";
      assertNative(row, native, expectedEnv, api);
      row.role = api ? "native-api" : "native-lsp";
    }
    assert.deepEqual(statIdentity(fs.readFileSync(prefix + "/stat", "utf8")), {
      parent_pid: identity.parent_pid, start_ticks: identity.start_ticks,
    }, "PID/start/parent stayed the same during the non-atomic observation");
    return { row };
  } catch (error) {
    let partialRace = gone(error);
    // A legitimate fork-to-exec transition can split the separately read exe,
    // argv and mapping records. Retain that observed race as partial evidence,
    // rather than falsely accusing the new normal Go image of substitution.
    if (!partialRace && row.executable) {
      try {
        const after = fs.realpathSync(prefix + "/exe");
        if (after !== row.executable) {
          row.observed_exec_transition = { before: row.executable, after };
          partialRace = true;
        }
      } catch (later) { if (gone(later)) partialRace = true; }
    }
    return { row: { ...row, role: "unknown" }, error, disappeared: partialRace };
  }
}
function snapshot(rootPid, cli, native, backendSha, expectedEnv, includeRoot) {
  const result = { observed_at: new Date().toISOString(), rows: [], errors: [], contradictions: [], census_candidates: [],
    scope: "finite non-atomic census; not proof of every transient fork/exec/exit" };
  let listed;
  try { listed = census(rootPid); }
  catch (error) { result.errors.push({ pid: rootPid, phase: "census", ...info(error) }); return result; }
  result.errors.push(...listed.errors);
  result.census_candidates = listed.rows.map((row) => ({ ...row }));
  if (!listed.rows.some((row) => row.pid === rootPid)) {
    result.errors.push({ pid: rootPid, phase: "root-missing", partial: true, error: "root no longer observed; remembered identities are verified separately" });
    return result;
  }
  for (const identity of listed.rows) {
    if (!includeRoot && identity.pid === rootPid) continue;
    const actual = observe(identity, rootPid, cli, native, backendSha, expectedEnv);
    result.rows.push(actual.row);
    if (actual.error) {
      const issue = { ...identity, phase: "descendant-observation", ...info(actual.error) };
      (actual.disappeared ? result.errors : result.contradictions).push(issue);
    }
  }
  return result;
}
export function sampleNativeDescendants(rootPid, cli, native, backendSha, expectedEnv) {
  return snapshot(rootPid, cli, native, backendSha, expectedEnv, false);
}
export function liveCliTopology(rootPid, cli, native, backendSha, expectedEnv, onSnapshot = () => {}) {
  const result = snapshot(rootPid, cli, native, backendSha, expectedEnv, true);
  onSnapshot(result);
  // Unclassified global census races remain in the persisted snapshot. They
  // cannot establish another descendant and cannot prove universal absence.
  // Required root/selected-descendant observations still fail closed.
  assert.deepEqual(result.errors.filter((row) => row.phase !== "census-stat"), [], "strict boundary cannot admit a partial selected-process observation");
  assert.deepEqual(result.contradictions, []);
  return validateCliTopology(result.rows, rootPid, cli, native, backendSha, expectedEnv);
}
export function stableCliTopology(before, after) {
  const identity = (rows) => rows.map(({ role, pid, parent_pid, start_ticks, executable, executable_sha256,
    argv_base64, cwd, environment_sha256, guest }) => ({ role, pid, parent_pid, start_ticks, executable,
    executable_sha256, argv_base64, cwd, environment_sha256, guest })).sort((a, b) => a.pid - b.pid);
  assert.deepEqual(identity(after), identity(before), "same observed root/native identity, cwd, argv, environment and images");
}
export async function waitForRecordedExits(identities, timeout = 5000) {
  assert(Number.isFinite(timeout) && timeout >= 0 && timeout <= 5000);
  const unique = [...new Map(identities.map((row) => {
    assert(Number.isSafeInteger(row.pid) && row.pid > 0 && /^\d+$/u.test(row.start_ticks));
    return [row.pid + ":" + row.start_ticks, row];
  })).values()];
  const deadline = Date.now() + timeout;
  for (;;) {
    const pending = [];
    for (const identity of unique) {
      try {
        if (statIdentity(fs.readFileSync("/proc/" + identity.pid + "/stat", "utf8")).start_ticks === identity.start_ticks)
          pending.push(identity);
      } catch (error) { if (!gone(error)) throw error; }
    }
    if (!pending.length) return { identities_verified: unique.length, scope: "observed PID/start identities only" };
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("observed native processes did not retire within the single global counter cleanup cap: "
      + pending.map((row) => row.pid + ":" + row.start_ticks).join(","));
    await new Promise((resolve) => setTimeout(resolve, Math.min(10, remaining)));
  }
}
