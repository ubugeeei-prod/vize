import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const JOURNAL = "reached-session-files.jsonl";
const metadata = new Set(["attempt.json", "attempt.json.pending", "counter-audit.json", "counter-audit.json.pending"]);
function nameIsSafe(name) {
  assert(typeof name === "string" && name.length > 0 && path.basename(name) === name);
  assert(!name.includes("/") && !name.includes("\\") && ![".", ".."].includes(name));
}
function labelIsSafe(label) { assert(["base", "head"].includes(label)); }
function regular(root, label, name) {
  labelIsSafe(label); nameIsSafe(name);
  assert.equal(fs.realpathSync(root), root);
  const directory = path.join(root, label);
  assert.equal(fs.realpathSync(directory), directory);
  const file = path.join(directory, name);
  assert.equal(fs.realpathSync(file), file);
  const info = fs.lstatSync(file, { bigint: true });
  assert(info.isFile() && !info.isSymbolicLink());
  return file;
}
function readJournal(root) {
  const file = path.join(root, JOURNAL), records = [], errors = [];
  if (!fs.existsSync(file)) return { records, errors };
  assert.equal(fs.realpathSync(file), file);
  assert(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink());
  const bytes = fs.readFileSync(file), text = bytes.toString("utf8"), lines = text.split("\n");
  if (!Buffer.from(text).equals(bytes)) errors.push("invalid journal UTF8");
  if (lines.pop() !== "") errors.push("journal has an interrupted final line; no completion credit");
  for (const [index, line] of lines.entries()) {
    try {
      const row = JSON.parse(line);
      assert.equal(row.sequence, index + 1);
      labelIsSafe(row.label);
      assert(["directory", "checkpoint", "sealed", "observation-error"].includes(row.kind));
      if (["checkpoint", "sealed"].includes(row.kind)) {
        nameIsSafe(row.file);
        assert(Number.isSafeInteger(row.bytes) && row.bytes >= 0);
        assert.match(row.sha256, /^[a-f0-9]{64}$/u);
        assert.match(row.inode, /^\d+$/u);
        assert.match(row.device, /^\d+$/u);
      }
      records.push(row);
    } catch (error) { errors.push("journal line " + (index + 1) + ": " + error.message); }
  }
  return { records, errors };
}
function observe(root, label, name, prior = [], seal = false) {
  const file = regular(root, label, name);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const first = fs.fstatSync(fd, { bigint: true });
    assert(first.isFile());
    assert(first.size <= BigInt(Number.MAX_SAFE_INTEGER));
    const bytes = Number(first.size), device = String(first.dev), inode = String(first.ino);
    for (const row of prior) {
      assert.equal(row.device, device, "raw file device changed");
      assert.equal(row.inode, inode, "raw file identity changed");
      assert(row.bytes <= bytes, "checkpointed raw file was truncated");
      if (row.kind === "sealed") assert.equal(row.bytes, bytes, "sealed raw file grew");
    }
    const wanted = [...new Set([...prior.map((row) => row.bytes), bytes])].sort((a, b) => a - b);
    const hash = createHash("sha256"), hashes = new Map(), chunk = Buffer.allocUnsafe(65536);
    let position = 0;
    for (const end of wanted) {
      while (position < end) {
        const count = fs.readSync(fd, chunk, 0, Math.min(chunk.length, end - position), position);
        assert(count > 0, "raw file truncated during observation");
        hash.update(chunk.subarray(0, count)); position += count;
      }
      hashes.set(end, hash.copy().digest("hex"));
    }
    for (const row of prior) assert.equal(hashes.get(row.bytes), row.sha256, "checkpointed raw prefix changed");
    const last = fs.fstatSync(fd, { bigint: true }), current = fs.lstatSync(file, { bigint: true });
    assert.equal(last.ino, first.ino); assert.equal(last.dev, first.dev);
    const exact = seal || prior.some((row) => row.kind === "sealed");
    if (exact) {
      assert.equal(last.size, first.size, "sealed raw file changed size during observation");
      assert.equal(current.size, first.size, "sealed raw pathname changed size during observation");
    } else {
      assert(last.size >= first.size);
      assert(current.size >= first.size);
    }
    assert.equal(current.ino, first.ino); assert.equal(current.dev, first.dev);
    assert(current.isFile() && !current.isSymbolicLink());
    assert.equal(regular(root, label, name), file);
    return { label, file: name, bytes, sha256: hashes.get(bytes), device, inode };
  } finally { fs.closeSync(fd); }
}
function append(root, row) {
  const fd = fs.openSync(path.join(root, JOURNAL),
    fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(row) + "\n"); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
}
export function reachedInventory(root, label) {
  labelIsSafe(label);
  const loaded = readJournal(root);
  assert.deepEqual(loaded.errors, [], "do not append over an interrupted journal");
  const records = loaded.records;
  const add = (row) => {
    const complete = { sequence: records.length + 1, observed_at: new Date().toISOString(), ...row };
    append(root, complete); records.push(complete);
  };
  assert(!records.some((row) => row.kind === "directory" && row.label === label), "one reached attempt directory per arm");
  add({ label, kind: "directory" });
  function checkpoint(name, seal = false) {
    assert(!metadata.has(name), "mutable state is not an append-only raw stream");
    const prior = records.filter((row) => row.label === label && row.file === name && ["checkpoint", "sealed"].includes(row.kind));
    const row = observe(root, label, name, prior, seal);
    add({ ...row, kind: seal ? "sealed" : "checkpoint" });
    return row;
  }
  function all(seal = false) {
    const rows = [];
    for (const name of fs.readdirSync(path.join(root, label)).sort()) {
      if (metadata.has(name)) continue;
      try { rows.push({ file: name, state: "verified", receipt: checkpoint(name, seal) }); }
      catch (error) {
        add({ label, file: name, kind: "observation-error", error: String(error.stack ?? error) });
        rows.push({ file: name, state: "failed", error: String(error.stack ?? error) });
      }
    }
    return rows;
  }
  return { checkpoint, all };
}

// This builder never upgrades a partial run. A killed producer's last durable
// prefix is checked, while late-created files are explicitly first seen now.
// Every file gets its own guard, so one missing/corrupt file cannot skip others.
export function reachedFinalChecks(root, requireSealed = false, expectedLabels = []) {
  let loaded;
  try { loaded = readJournal(root); }
  catch (error) { loaded = { records: [], errors: [String(error.stack ?? error)] }; }
  const checks = [];
  checks.push(["reached-journal-grammar", () => assert.deepEqual(loaded.errors, [])]);
  checks.push(["reached-observation-errors", () =>
    assert.equal(loaded.records.filter((row) => row.kind === "observation-error").length, 0)]);
  const indexed = new Map();
  for (const row of loaded.records) {
    if (!["checkpoint", "sealed"].includes(row.kind)) continue;
    const key = row.label + "/" + row.file;
    const rows = indexed.get(key) ?? [];
    rows.push(row); indexed.set(key, rows);
  }
  const reachedLabels = new Set(loaded.records.map((row) => row.label));
  for (const label of expectedLabels) {
    if (["base", "head"].includes(label)) reachedLabels.add(label);
    else checks.push(["reached-expected-label-" + label, () => labelIsSafe(label)]);
  }
  for (const label of ["base", "head"])
    if (fs.existsSync(path.join(root, label))) reachedLabels.add(label);
  for (const label of reachedLabels) {
    const directory = path.join(root, label);
    checks.push(["reached-directory-record-" + label, () =>
      assert.equal(loaded.records.filter((row) => row.kind === "directory" && row.label === label).length, 1)]);
    checks.push(["reached-directory-physical-" + label, () => {
      assert.equal(fs.realpathSync(directory), directory);
      const info = fs.lstatSync(directory);
      assert(info.isDirectory() && !info.isSymbolicLink());
    }]);
    try {
      for (const name of fs.readdirSync(directory)) {
        if (metadata.has(name)) continue;
        const key = label + "/" + name;
        if (!indexed.has(key)) indexed.set(key, []);
      }
    } catch (error) {
      checks.push(["reached-directory-" + label, () => { throw error; }]);
    }
  }
  for (const [key, prior] of indexed) {
    const slash = key.indexOf("/"), label = key.slice(0, slash), name = key.slice(slash + 1);
    checks.push(["reached-raw-" + key, () => {
      const receipt = observe(root, label, name, prior);
      const sealed = prior.some((row) => row.kind === "sealed");
      if (requireSealed) assert(sealed, "complete diagnosis requires an exact sealed raw file");
      return {
        ...receipt, checkpoints_verified: prior.length,
        custody: sealed ? "sealed exact file"
          : prior.length ? "partial append-preserving snapshot; no completion credit"
            : "first observed during final custody; no earlier custody or completion credit",
      };
    }]);
  }
  return checks;
}
