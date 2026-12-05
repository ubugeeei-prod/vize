import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha } from "./common.mjs";

export function statIdentity(text) {
  const end = text.lastIndexOf(")");
  assert(end >= 0);
  const values = text.slice(end + 2).trim().split(/\s+/u);
  assert(values.length >= 20);
  const parent = Number(values[1]), start = values[19];
  assert(Number.isSafeInteger(parent) && parent > 0 && /^\d+$/u.test(start));
  return { parent_pid: parent, start_ticks: start };
}
export function decodeMappings(text) {
  return text.split("\n").filter(Boolean).map((line) => {
    const found = /^([a-f0-9]+)-([a-f0-9]+) ([rwxps-]{4}) ([a-f0-9]+) ([a-f0-9]+:[a-f0-9]+) (\d+)(?:\s+(.*))?$/u.exec(line);
    assert(found, "actual proc maps grammar");
    return {
      start: BigInt("0x" + found[1]).toString(), end: BigInt("0x" + found[2]).toString(),
      permissions: found[3], offset: BigInt("0x" + found[4]).toString(),
      device: found[5], inode: found[6], file: found[7] ?? null,
    };
  });
}
export function validateTopology(rows, rootPid, cli, native, backendSha) {
  assert.equal(rows.length, 2, "two instrumented processes containing exactly CLI and native guests");
  const root = rows.find((row) => row.pid === rootPid);
  assert(root);
  const child = rows.find((row) => row.pid !== rootPid);
  assert.equal(child.parent_pid, rootPid, "actual native process descends from actual CLI process");
  for (const [row, guest] of [[root, cli], [child, native]]) {
    assert.equal(row.executable_sha256, backendSha, "actual Callgrind backend, not guest /proc/exe fiction");
    const mappings = row.mappings.filter((mapping) => mapping.file === guest.path);
    assert(mappings.length > 0 && mappings.some((mapping) => mapping.permissions.includes("x")));
    assert.equal(row.guest.sha256, guest.sha256);
    assert.equal(row.guest.path, guest.path);
    assert.equal(row.guest.bytes, guest.bytes);
    const args = Buffer.from(row.argv_base64, "base64").toString("utf8").split("\0").filter(Boolean);
    assert.equal(args.filter((arg) => arg === guest.path).length, 1);
    assert.deepEqual(args.slice(args.indexOf(guest.path)), [
      guest.path, ...(row.pid === rootPid ? ["lsp", "--stdio"] : ["--lsp", "--stdio"]),
    ]);
  }
  return rows;
}
export function liveTopology(rootPid, cli, native, backendSha) {
  const all = [];
  for (const name of fs.readdirSync("/proc")) {
    if (!/^\d+$/u.test(name)) continue;
    try { all.push({ pid: Number(name), ...statIdentity(fs.readFileSync("/proc/" + name + "/stat", "utf8")) }); }
    catch { /* An unrelated process may exit during census. Required descendants are checked below. */ }
  }
  const selected = new Set([rootPid]);
  for (let changed = true; changed;) {
    changed = false;
    for (const row of all) if (selected.has(row.parent_pid) && !selected.has(row.pid)) { selected.add(row.pid); changed = true; }
  }
  const rows = all.filter((row) => selected.has(row.pid)).map((row) => {
    const prefix = "/proc/" + row.pid;
    const executable = fs.realpathSync(prefix + "/exe");
    const maps = fs.readFileSync(prefix + "/maps", "utf8");
    const mappings = decodeMappings(maps);
    const guest = row.pid === rootPid ? cli : native;
    const mapped = mappings.filter((mapping) => mapping.file === guest.path);
    assert(mapped.length > 0);
    const bytes = fs.readFileSync(guest.path);
    // Read the mapped inode, not only a file with the same spelling.
    for (const mapping of mapped) {
      const stat = fs.statSync(guest.path);
      assert.equal(String(stat.ino), mapping.inode);
    }
    const argv = fs.readFileSync(prefix + "/cmdline");
    const result = {
      ...row, executable, executable_sha256: sha(fs.readFileSync(prefix + "/exe")),
      argv_base64: argv.toString("base64"), cwd: fs.realpathSync(prefix + "/cwd"),
      maps, mappings,
      guest: { path: guest.path, bytes: bytes.length, sha256: sha(bytes) },
    };
    assert.deepEqual(statIdentity(fs.readFileSync(prefix + "/stat", "utf8")), { parent_pid: row.parent_pid, start_ticks: row.start_ticks });
    return result;
  });
  return validateTopology(rows, rootPid, cli, native, backendSha);
}
export function stableTopology(before, after) {
  const summarize = (rows) => rows.map(({ pid, parent_pid, start_ticks, executable_sha256, guest }) => ({
    pid, parent_pid, start_ticks, executable_sha256, guest,
  })).sort((a, b) => a.pid - b.pid);
  assert.deepEqual(summarize(after), summarize(before), "guest process and mapping authority remains stable");
}
export async function waitForRecordedExit(identity, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const current = statIdentity(fs.readFileSync("/proc/" + identity.pid + "/stat", "utf8"));
      if (current.start_ticks !== identity.start_ticks) return;
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ESRCH") return;
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("recorded native process did not terminate within the separate 5-second counter cleanup cap");
}
