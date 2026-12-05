import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { PIN, sha, guestEnvironment, requirePlan, validateMetadata, validateArchive } from "./common.mjs";
import { decodeGoRanges, containingRange } from "./go_ranges.mjs";
import { validateGraphs } from "./graphs.mjs";
import { validateTopology, stableTopology, decodeMappings, statIdentity } from "./processes.mjs";
import { allFinally, trackedReceipt, directoryReceipt, imageReceipt, workspaceChecks } from "./custody.mjs";
import { recorded } from "./commands.mjs";
import { counterArgs } from "./wire.mjs";
import { reachedInventory, reachedFinalChecks } from "./reached.mjs";

const temporary = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lsp-art-counter-synthetic-")));
const cleanup = (root) => fs.rmSync(root, { recursive: true, force: true });
function syntheticGo() {
  const bytes = Buffer.alloc(1024), textAddress = 0x401000;
  bytes.set([127, 69, 76, 70, 2, 1]); bytes.writeUInt16LE(2, 16);
  bytes.writeBigUInt64LE(64n, 40); bytes.writeUInt16LE(64, 58); bytes.writeUInt16LE(4, 60); bytes.writeUInt16LE(3, 62);
  const names = Buffer.from("\0.text\0.gopclntab\0.shstrtab\0");
  const section = (index, name, address, offset, size) => {
    const at = 64 + index * 64;
    bytes.writeUInt32LE(name, at); bytes.writeBigUInt64LE(BigInt(address), at + 16);
    bytes.writeBigUInt64LE(BigInt(offset), at + 24); bytes.writeBigUInt64LE(BigInt(size), at + 32);
  };
  section(1, 1, textAddress, 320, 24);
  section(2, 7, 0, 352, 256);
  section(3, 18, 0, 640, names.length);
  names.copy(bytes, 640);
  const data = bytes.subarray(352, 608);
  data.writeUInt32LE(0xfffffff1, 0); data.set([0, 0, 1, 8], 4);
  data.writeBigUInt64LE(2n, 8); data.writeBigUInt64LE(1n, 16);
  data.writeBigUInt64LE(72n, 32); data.writeBigUInt64LE(128n, 64);
  Buffer.from("runtime.gcStart\0ls.ProvideReferences\0").copy(data, 72);
  data.writeUInt32LE(0, 128); data.writeUInt32LE(56, 132);
  data.writeUInt32LE(8, 136); data.writeUInt32LE(72, 140); data.writeUInt32LE(16, 144);
  data.writeUInt32LE(0, 184); data.writeInt32LE(0, 188);
  data.writeUInt32LE(8, 200); data.writeInt32LE(16, 204);
  const ranges = [
    { end: textAddress + 8, name: "runtime.gcStart", start: textAddress },
    { end: textAddress + 16, name: "ls.ProvideReferences", start: textAddress + 8 },
  ];
  const pin = {
    image_sha256: sha(bytes), pclntab_bytes: data.length, pclntab_sha256: sha(data),
    range_count: 2, canonical_ranges_sha256: sha(Buffer.from(JSON.stringify(ranges))), trailing_text_bytes: 8,
  };
  return { bytes, pin, ranges };
}
const graph = (pid, thread, command, total, body) => Buffer.from(
  "# callgrind format\nversion: 1\ncreator: callgrind-synthetic\npid: " + pid +
  "\ncmd: " + command + "\npart: 1\nthread: " + thread +
  "\npositions: instr line\nevents: Ir\nsummary: " + total + "\n" + body + "\ntotals: " + total + "\n",
);
function fixtures() {
  const expected = [
    { role: "cli", pid: 101, parent_pid: 900, image: "/fixture/cli", command: "/fixture/cli lsp --stdio" },
    { role: "native", pid: 202, parent_pid: 101, image: "/fixture/tsc", command: "/fixture/tsc --lsp --stdio" },
  ];
  const files = [
    { name: "callgrind.out.101", bytes: Buffer.alloc(0) },
    { name: "callgrind.out.101-01", bytes: graph(101, 1, expected[0].command, 7, "ob=(1) /fixture/cli\nfl=(1) ???\nfn=(1) cli\n0x1000 0 7") },
    { name: "callgrind.out.202", bytes: Buffer.alloc(0) },
    { name: "callgrind.out.202-01", bytes: graph(202, 1, expected[1].command, 4, "ob=(1) /fixture/tsc\nfl=(1) ???\nfn=(1) go\n0x401000 0 4\njcnd=1/1 +4 0\n* 0") },
    { name: "callgrind.out.202-02", bytes: graph(202, 2, expected[1].command, 8, "ob=(1)\nfl=(1)\nfn=(1)\n0x401008 0 8\ncfn=(1)\ncalls=1 0x401000 0\n* 0 999999") },
    { name: "callgrind.out.202-03", bytes: graph(202, 3, expected[1].command, 0, "") },
  ];
  const logs = expected.map((row) => ({
    name: "valgrind.log." + row.pid,
    bytes: Buffer.from("==" + row.pid + "== Callgrind, synthetic\n==" + row.pid + "== Command: " + row.command +
      "\n==" + row.pid + "== Parent PID: " + row.parent_pid +
      "\n==" + row.pid + "== Collected : " + (row.role === "cli" ? 7 : 12) + "\n"),
  }));
  return { files, logs, expected, ranges: syntheticGo().ranges };
}
const checked = (value) => validateGraphs(value.files, value.logs, value.expected, value.ranges);

test("proposal cannot rebuild products, run an extra guest or resample latency", () => {
  const run = fs.readFileSync(new URL("./run.mjs", import.meta.url), "utf8");
  const wire = fs.readFileSync(new URL("./wire.mjs", import.meta.url), "utf8");
  const workflow = fs.readFileSync(new URL("../../../../.github/workflows/05-lsp-vs-volar.yml", import.meta.url), "utf8");
  assert(!/performance\.now|hrtime|percentile|elapsed\s*=/u.test(wire));
  assert.equal((wire.match(/new LspWire\(/gu) ?? []).length, 1);
  assert(run.includes("PIN.plan.labels.entries()"));
  assert(run.includes('manifest.qualified = false'));
  assert(!/command\([^;\n]+(?:cargo|rustc|--version.*virtual-warm)/u.test(run));
  assert.equal((workflow.match(/^  diagnose:/gmu) ?? []).length, 1);
  assert(!/^  warm:/mu.test(workflow));
  assert(workflow.includes("if: always()") && workflow.includes("run.mjs finalize"));
});

test("exact two labels, original deadlines and no extra arm are immutable", () => {
  requirePlan(structuredClone(PIN.plan));
  for (const [key, value] of [["labels", ["base", "head", "base"]], ["warmup", 64], ["requests", 256], ["input", "sfc"], ["request_timeout_ms", 60000]]) {
    const plan = structuredClone(PIN.plan); plan[key] = value;
    assert.throws(() => requirePlan(plan));
  }
  const args = counterArgs("/fixture/cli", "/fixture/out");
  assert.deepEqual(args.slice(-3), ["/fixture/cli", "lsp", "--stdio"]);
  assert(args.includes("--trace-children=yes") && args.includes("--collect-atstart=yes"));
  assert(!args.some((value) => /toggle|zero|dump-every|fn-skip|collect-bus/u.test(value)));
});
test("metadata binding refuses another immutable producer, archive or image", () => {
  const metadata = {
    id: PIN.artifact.id, name: "lsp-virtual-warm-47438050896-1", size_in_bytes: PIN.artifact.zip_bytes,
    digest: "sha256:" + PIN.artifact.zip_sha256, expired: false,
    workflow_run: { id: PIN.artifact.run_id, head_sha: PIN.artifact.producer },
  };
  validateMetadata(metadata);
  const wrong = structuredClone(metadata); wrong.workflow_run.head_sha = "0".repeat(40);
  assert.throws(() => validateMetadata(wrong));
  assert.throws(() => validateArchive(Buffer.from("not the retained archive")));
  const toy = syntheticGo();
  assert.deepEqual(decodeGoRanges(toy.bytes, toy.pin).ranges, toy.ranges);
  const changed = Buffer.from(toy.bytes); changed[320] = 1;
  assert.throws(() => decodeGoRanges(changed, toy.pin));
});
test("Go entries, terminal bounds and canonical range table cannot be forged", () => {
  const toy = syntheticGo();
  const wrong = { ...toy.pin, canonical_ranges_sha256: "0".repeat(64) };
  assert.throws(() => decodeGoRanges(toy.bytes, wrong));
  assert.equal(containingRange(toy.ranges, 0x401000)?.name, "runtime.gcStart");
  assert.equal(containingRange(toy.ranges, 0x401008)?.name, "ls.ProvideReferences");
  assert.equal(containingRange(toy.ranges, 0x401010), null);
  const broken = Buffer.from(toy.bytes); broken.writeUInt32LE(7, 352 + 200);
  const pin = { ...toy.pin, image_sha256: sha(broken), pclntab_sha256: sha(broken.subarray(352, 608)) };
  assert.throws(() => decodeGoRanges(broken, pin));
});
test("all thread bodies, summaries, footers and process Collected reconcile", () => {
  const data = fixtures(), result = checked(data);
  assert.equal(result.threads.length, 4);
  assert.equal(result.placeholders.length, 2);
  assert.equal(result.processes.find((p) => p.role === "native").collected_Ir, "12");
  assert.deepEqual(result.processes.find((p) => p.role === "native").native_self_by_name,
    { "runtime.gcStart": "4", "ls.ProvideReferences": "8" });
  assert.equal(result.processes.find((p) => p.role === "native").native_self_by_exact_Go_range.length, 2);
  assert.deepEqual(checked({ ...data, files: data.files.slice().reverse() }).processes.map((p) => p.collected_Ir).sort(), ["12", "7"]);
});
test("duplicate Go names retain distinct ranges and a separate name aggregate", () => {
  const data = fixtures();
  data.ranges = data.ranges.map((range) => ({ ...range, name: "same.Go.name" }));
  const native = checked(data).processes.find((p) => p.role === "native");
  assert.deepEqual(native.native_self_by_exact_Go_range.map(({ start, end, Ir }) => ({ start, end, Ir })), [
    { start: 0x401000, end: 0x401008, Ir: "4" }, { start: 0x401008, end: 0x401010, Ir: "8" },
  ]);
  assert.deepEqual(native.native_self_by_name, { "same.Go.name": "12" });
});
test("zero-cost Go-range keys cannot supply positive attribution credit", () => {
  const data = fixtures();
  data.files[3].bytes = graph(202, 1, data.expected[1].command, 5,
    "ob=(1) /fixture/tsc\nfl=(1) ???\nfn=(1) go\n0x401000 0 0\nob=(2) /lib/synthetic.so\nfn=(2) other\n0x1000 0 5");
  data.files[4].bytes = graph(202, 2, data.expected[1].command, 0,
    "ob=(1)\nfl=(1)\nfn=(1)\n0x401008 0 0");
  data.logs[1].bytes = Buffer.from(data.logs[1].bytes.toString().replace("Collected : 12", "Collected : 5"));
  assert.throws(() => checked(data), /positive self Ir/u);
});
test("jfi and fe use the shared file namespace and jump/call targets remain strict", () => {
  const data = fixtures();
  data.files[3].bytes = Buffer.from(data.files[3].bytes.toString()
    .replace("0x401000 0 4\n", "fi=(2) /fixture/header.h\n0x401000 0 4\nfe=(1)\njfi=(1)\n"));
  assert.equal(checked(data).processes.find((p) => p.role === "native").collected_Ir, "12");
  for (const [before, after] of [["jfi=(1)", "jfi=(999)"], ["jcnd=1/1", "jcnd=2/1"], ["jcnd=1/1 +4 0", "jcnd=1/1 +4"]]) {
    const changed = structuredClone(data);
    changed.files[3].bytes = Buffer.from(data.files[3].bytes.toString().replace(before, after));
    assert.throws(() => checked(changed));
  }
  const changed = fixtures();
  changed.files[4].bytes = Buffer.from(changed.files[4].bytes.toString().replace("calls=1 0x401000 0", "calls=1 0x401000"));
  assert.throws(() => checked(changed));
});
test("an empty base is separate metadata, never a zero graph or a missing process", () => {
  const data = fixtures();
  assert.throws(() => checked({ ...data, files: data.files.filter((f) => f.bytes.length === 0) }));
  for (const name of ["callgrind.out.999", "callgrind.out.202-04"]) {
    assert.throws(() => checked({ ...data, files: [...data.files, { name, bytes: Buffer.alloc(0) }] }));
  }
});
test("missing threads, duplicate scopes, extra traced processes and bad totals refuse", () => {
  const data = fixtures();
  assert.throws(() => checked({ ...data, files: data.files.filter((f) => f.name !== "callgrind.out.202-02") }));
  assert.throws(() => checked({ ...data, files: [...data.files, { ...data.files[4], name: "callgrind.out.202-09" }] }));
  assert.throws(() => checked({ ...data, logs: [...data.logs, { name: "valgrind.log.999", bytes: Buffer.alloc(0) }] }));
  const bad = structuredClone(data); bad.logs[1].bytes = Buffer.from(bad.logs[1].bytes.toString().replace("Collected : 12", "Collected : 11"));
  assert.throws(() => checked(bad));
});
test("large exact counter totals never round through floating point", () => {
  const data = fixtures(), huge = (2n ** 60n + 3n).toString();
  data.files[1].bytes = graph(101, 1, data.expected[0].command, huge, "ob=(1) /fixture/cli\nfl=(1) ???\nfn=(1) cli\n0x1000 0 " + huge);
  data.logs[0].bytes = Buffer.from(data.logs[0].bytes.toString().replace("Collected : 7", "Collected : " + huge));
  assert.equal(checked(data).processes.find((p) => p.role === "cli").collected_Ir, huge);
});
test("a graph's actual filename binds PID, thread and part", () => {
  for (const name of ["callgrind.out.999-02", "callgrind.out.202-09", "callgrind.out.202.2-02"]) {
    const data = fixtures(); data.files[4].name = name;
    assert.throws(() => checked(data));
  }
});
test("truncated associations, forged self costs and unresolved shared IDs refuse", () => {
  for (const [before, after] of [["0x401008 0 8", "0x401008 0 9"], ["fn=(1)\n", "fn=(99)\n"], ["* 0 999999", ""]]) {
    const data = fixtures();
    data.files[4].bytes = Buffer.from(data.files[4].bytes.toString().replace(before, after));
    assert.throws(() => checked(data));
  }
  const data = fixtures(); data.files[3].bytes = Buffer.from(data.files[3].bytes.toString().replace("* 0\n", "* 0 2\n"));
  assert.throws(() => checked(data));
});
test("guest environment excludes credentials and refuses loader/runtime overrides", () => {
  const env = guestEnvironment({ PATH: "/bin", HOME: "/home/test", GH_TOKEN: "synthetic-secret", GITHUB_TOKEN: "synthetic-secret" }, "/fixture/tsc");
  assert.deepEqual(env, { PATH: "/bin", HOME: "/home/test", CORSA_PATH: "/fixture/tsc" });
  for (const key of ["LD_PRELOAD", "VALGRIND_OPTS", "GOMAXPROCS", "RAYON_NUM_THREADS", "VIZE_PROFILE"]) {
    assert.throws(() => guestEnvironment({ [key]: "1" }, "/fixture/tsc"));
  }
});
function topology() {
  const cli = { path: "/fixture/cli", sha256: "cli", bytes: 10 };
  const native = { path: "/fixture/tsc", sha256: "native", bytes: 20 };
  const rows = [cli, native].map((guest, i) => ({
    pid: i ? 202 : 101, parent_pid: i ? 101 : 900, start_ticks: i ? "20" : "10",
    executable_sha256: "callgrind-backend", guest,
    argv_base64: Buffer.from(["/engine", guest.path, ...(i ? ["--lsp", "--stdio"] : ["lsp", "--stdio"]), ""].join("\0")).toString("base64"),
    mappings: [{ file: guest.path, permissions: "r-xp" }],
  }));
  return { rows, cli, native };
}
test("actual guest mappings, lineage, argv and start identity are required", () => {
  const x = topology();
  validateTopology(x.rows, 101, x.cli, x.native, "callgrind-backend");
  for (const mutate of [
    (r) => { r[1].parent_pid = 900; }, (r) => { r[1].executable_sha256 = "guest-not-engine"; },
    (r) => { r[1].mappings = []; }, (r) => { r[1].argv_base64 = Buffer.from("/fixture/tsc\0--api\0").toString("base64"); },
  ]) {
    const rows = structuredClone(x.rows); mutate(rows);
    assert.throws(() => validateTopology(rows, 101, x.cli, x.native, "callgrind-backend"));
  }
  const after = structuredClone(x.rows); after[1].start_ticks = "21";
  assert.throws(() => stableTopology(x.rows, after));
  assert.equal(decodeMappings("00401000-00402000 r-xp 00000000 08:01 123 /fixture/tsc\n")[0].inode, "123");
  assert.equal(statIdentity("101 (a tricky) name) S 99 " + Array(17).fill("0").join(" ") + " 1234").start_ticks, "1234");
});
function git(root, args) {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
test("actual synthetic Git bytes defeat assume-unchanged and parent symlinks", () => {
  const root = temporary();
  try {
    git(root, ["init", "-q"]); git(root, ["config", "user.email", "synthetic@example.invalid"]); git(root, ["config", "user.name", "Synthetic"]);
    fs.mkdirSync(path.join(root, "inside")); fs.writeFileSync(path.join(root, "inside/owner"), "original");
    git(root, ["add", "."]); git(root, ["commit", "-qm", "synthetic fixture"]);
    const head = git(root, ["rev-parse", "HEAD"]); trackedReceipt(root, head);
    git(root, ["update-index", "--assume-unchanged", "inside/owner"]);
    fs.writeFileSync(path.join(root, "inside/owner"), "mutated");
    assert.throws(() => trackedReceipt(root, head));
    fs.writeFileSync(path.join(root, "inside/owner"), "original");
    fs.renameSync(path.join(root, "inside"), path.join(root, "original-parent"));
    fs.symlinkSync("original-parent", path.join(root, "inside"), "dir");
    assert.throws(() => trackedReceipt(root, head));
  } finally { cleanup(root); }
});
test("dependency graph snapshots cover actual bytes and reject escaping links", () => {
  const root = temporary();
  try {
    fs.writeFileSync(path.join(root, "type.d.ts"), "export {}");
    const before = directoryReceipt(root);
    fs.writeFileSync(path.join(root, "type.d.ts"), "export const x: number");
    assert.notEqual(directoryReceipt(root).sha256, before.sha256);
    fs.symlinkSync(os.tmpdir(), path.join(root, "escape"));
    assert.throws(() => directoryReceipt(root));
  } finally { cleanup(root); }
});
test("every final guard runs, including deleted retained copies after an earlier failure", () => {
  const root = temporary(), visited = [];
  try {
    const file = path.join(root, "copy"); fs.writeFileSync(file, "synthetic"); fs.chmodSync(file, 0o755);
    const before = imageReceipt(file); fs.unlinkSync(file);
    const rows = allFinally([
      ["first", () => { visited.push("first"); throw Error("synthetic first failure"); }],
      ["retained-copy", () => { visited.push("copy"); assert.deepEqual(imageReceipt(file), before); }],
      ["last", () => { visited.push("last"); return 1; }],
    ]);
    assert.deepEqual(visited, ["first", "copy", "last"]);
    assert.deepEqual(rows.map((r) => r.state), ["failed", "failed", "verified"]);
  } finally { cleanup(root); }
});
test("a partially created workspace cannot prevent independent source/image guards", () => {
  const root = temporary(), visited = [];
  try {
    fs.writeFileSync(path.join(root, "tsconfig.json"), "{}");
    const expected = [
      { relative: "tsconfig.json", sha256: sha(Buffer.from("{}")) },
      { relative: "Warm.art.vue", sha256: sha(Buffer.from("frozen source")) },
      { relative: "Foreign.art.vue", sha256: sha(Buffer.from("frozen source")) },
    ];
    const rows = allFinally([
      ["source", () => { visited.push("source"); }],
      ...workspaceChecks(root, expected),
      ["image", () => { visited.push("image"); }],
    ]);
    assert.deepEqual(visited, ["source", "image"]);
    assert.equal(rows.filter((row) => row.state === "failed").length, 2);
    assert.equal(allFinally(workspaceChecks(root, undefined)).length, 0);
  } finally { cleanup(root); }
});
test("partial raw prefixes can append but mutation, loss or symlink replacement refuses", () => {
  const root = temporary();
  try {
    fs.mkdirSync(path.join(root, "base"));
    const inventory = reachedInventory(root, "base"), file = path.join(root, "base/client.wire");
    fs.writeFileSync(file, "partial");
    inventory.checkpoint("client.wire");
    fs.appendFileSync(file, "-more");
    let rows = allFinally(reachedFinalChecks(root));
    assert(rows.every((row) => row.state === "verified"));
    assert(rows.find((row) => row.name === "reached-raw-base/client.wire").receipt.custody.startsWith("partial"));
    assert(allFinally(reachedFinalChecks(root, true)).some((row) => row.state === "failed"));
    fs.writeFileSync(file, "MUTATED-more");
    rows = allFinally(reachedFinalChecks(root));
    assert(rows.some((row) => row.name === "reached-raw-base/client.wire" && row.state === "failed"));
    fs.unlinkSync(file); fs.symlinkSync("/dev/null", file);
    assert(allFinally(reachedFinalChecks(root)).some((row) => row.state === "failed"));
  } finally { cleanup(root); }
});
test("only sealed exact raw bytes can support complete-diagnostic final custody", () => {
  const root = temporary();
  try {
    fs.mkdirSync(path.join(root, "base"));
    const inventory = reachedInventory(root, "base"), file = path.join(root, "base/valgrind.log.101");
    fs.writeFileSync(file, "complete log");
    assert(inventory.all(true).every((row) => row.state === "verified"));
    assert(allFinally(reachedFinalChecks(root, true)).every((row) => row.state === "verified"));
    fs.appendFileSync(file, "unexpected growth");
    assert(allFinally(reachedFinalChecks(root, true)).some((row) => row.state === "failed"));
  } finally { cleanup(root); }
});
test("lost reached directories and interrupted directory construction remain independent failures", () => {
  const root = temporary(), visited = [];
  try {
    fs.mkdirSync(path.join(root, "base"));
    reachedInventory(root, "base");
    fs.rmdirSync(path.join(root, "base"));
    const rows = allFinally([
      ...reachedFinalChecks(root, false, ["base", "head"]),
      ["other-image", () => { visited.push("image"); }],
    ]);
    assert.equal(rows.find((row) => row.name === "reached-directory-physical-base").state, "failed");
    assert.equal(rows.find((row) => row.name === "reached-directory-record-base").state, "verified");
    assert.equal(rows.find((row) => row.name === "reached-directory-physical-head").state, "failed");
    assert.equal(rows.find((row) => row.name === "reached-directory-record-head").state, "failed");
    assert.deepEqual(visited, ["image"]);
  } finally { cleanup(root); }
});
test("interrupted journals preserve valid-prefix checks and independently discovered raw files", () => {
  const root = temporary(), visited = [];
  try {
    fs.mkdirSync(path.join(root, "base"));
    const inventory = reachedInventory(root, "base");
    fs.writeFileSync(path.join(root, "base/client.wire"), "partial wire");
    inventory.checkpoint("client.wire");
    const journal = path.join(root, "reached-session-files.jsonl");
    fs.appendFileSync(journal, '{"sequence":');
    fs.writeFileSync(path.join(root, "base/callgrind.out.101-01"), "late partial graph");
    const before = fs.readFileSync(journal);
    const rows = allFinally([...reachedFinalChecks(root), ["other-image", () => { visited.push("image"); }]]);
    assert(rows.some((row) => row.name === "reached-journal-grammar" && row.state === "failed"));
    assert.equal(rows.find((row) => row.name === "reached-raw-base/client.wire").state, "verified");
    assert(rows.find((row) => row.name === "reached-raw-base/callgrind.out.101-01").receipt.custody.startsWith("first observed"));
    assert(fs.readFileSync(journal).equals(before), "finalization never repairs or replaces the interrupted journal");
    assert.deepEqual(visited, ["image"]);
  } finally { cleanup(root); }
});
test("a hard-killed synthetic session retains prefix evidence and late native graph discovery", async () => {
  const root = temporary();
  try {
    fs.mkdirSync(path.join(root, "base"));
    const module = new URL("./reached.mjs", import.meta.url).href;
    const code = "import fs from 'node:fs';import {reachedInventory} from " + JSON.stringify(module) +
      ";const root=" + JSON.stringify(root) + ";const inv=reachedInventory(root,'base');" +
      "fs.writeFileSync(root+'/base/client.wire','partial frame');fs.writeFileSync(root+'/base/guest-base.stderr','stderr');inv.all();" +
      "fs.writeFileSync(root+'/ready','ready');setTimeout(()=>{},5000);";
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: "ignore" });
    const exited = new Promise((resolve) => child.on("close", resolve));
    let ready = false;
    for (let i = 0; i < 200; i++) {
      if (fs.existsSync(path.join(root, "ready"))) { ready = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert(ready); child.kill("SIGKILL"); await exited;
    fs.appendFileSync(path.join(root, "base/client.wire"), "-tail");
    fs.writeFileSync(path.join(root, "base/callgrind.out.101-01"), "native wrote after supervisor died");
    let rows = allFinally(reachedFinalChecks(root));
    assert(rows.every((row) => row.state === "verified"));
    assert.equal(rows.find((row) => row.name === "reached-raw-base/client.wire").receipt.checkpoints_verified, 1);
    assert(rows.find((row) => row.name === "reached-raw-base/callgrind.out.101-01").receipt.custody.startsWith("first observed"));
    fs.unlinkSync(path.join(root, "base/guest-base.stderr"));
    rows = allFinally(reachedFinalChecks(root));
    assert.equal(rows.find((row) => row.name === "reached-raw-base/guest-base.stderr").state, "failed");
    assert.equal(rows.find((row) => row.name === "reached-raw-base/callgrind.out.101-01").state, "verified");
    assert(allFinally(reachedFinalChecks(root, true)).some((row) => row.state === "failed"));
  } finally { cleanup(root); }
});
test("nonzero unrelated Node commands retain the real end status and raw streams", () => {
  const root = temporary();
  try {
    assert.throws(() => recorded(root, "synthetic-failure", process.execPath, ["-e", "process.stdout.write('out');process.stderr.write('err');process.exit(7)"], {
      cwd: root, env: { PATH: process.env.PATH }, timeout: 3000,
    }));
    const rows = fs.readFileSync(path.join(root, "commands.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(rows.map((r) => r.event), ["start", "end"]);
    assert.equal(rows[1].status, 7);
    assert.equal(fs.readFileSync(path.join(root, "synthetic-failure.stdout"), "utf8"), "out");
    assert.equal(fs.readFileSync(path.join(root, "synthetic-failure.stderr"), "utf8"), "err");
  } finally { cleanup(root); }
});
test("a killed unrelated Node supervisor leaves a durable start, never a fake end", async () => {
  const root = temporary();
  try {
    const module = pathToFileURL(new URL("./commands.mjs", import.meta.url).pathname).href;
    const code = "import {recorded} from " + JSON.stringify(module) + ";recorded(" + JSON.stringify(root) +
      ",'synthetic-kill'," + JSON.stringify(process.execPath) + ",['-e',\"process.stdout.write('ready');setTimeout(()=>{},400)\"],{cwd:" +
      JSON.stringify(root) + ",env:{},timeout:3000});";
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: "ignore" });
    const exited = new Promise((resolve) => child.on("close", resolve));
    let ready = false;
    for (let i = 0; i < 200; i++) {
      const file = path.join(root, "synthetic-kill.stdout");
      if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === "ready") { ready = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert(ready);
    child.kill("SIGKILL"); await exited;
    const rows = fs.readFileSync(path.join(root, "commands.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(rows.map((r) => r.event), ["start"]);
    assert.equal(rows[0].timeout_ms, 3000);
  } finally { cleanup(root); }
});
test("synthetic ZIP paths, symlinks, duplicates and CRC errors refuse before replay", () => {
  const root = temporary();
  try {
    const create = "import sys,zipfile,pathlib,stat; p=pathlib.Path(sys.argv[1]); kind=sys.argv[2]; z=zipfile.ZipFile(p,'w'); " +
      "name={'traversal':'lsp-virtual-warm-custody/../../escape','absolute':'/escape'}.get(kind,'lsp-virtual-warm-custody/value.txt'); " +
      "i=zipfile.ZipInfo(name); i.external_attr=((stat.S_IFLNK|0o777)<<16) if kind=='symlink' else 0; " +
      "z.writestr(i,b'value'); z.writestr(i,b'duplicate') if kind=='duplicate' else None; z.close(); " +
      "data=p.read_bytes(); p.write_bytes(data.replace(b'value',b'wrong',1)) if kind=='crc' else None";
    const binding = path.join(root, "binding.json");
    fs.writeFileSync(binding, JSON.stringify({ entries: { "value.txt": {} } }));
    for (const kind of ["valid", "traversal", "absolute", "symlink", "duplicate", "crc"]) {
      const archive = path.join(root, kind + ".zip");
      assert.equal(spawnSync("python3", ["-c", create, archive, kind]).status, 0);
      const destination = path.join(root, kind);
      const result = spawnSync("python3", [new URL("./extract.py", import.meta.url).pathname, archive, destination, path.join(root, kind + ".json"), binding]);
      assert.equal(result.status === 0, kind === "valid", kind);
      assert(fs.existsSync(path.join(root, kind + ".json")), "partial member inventory is always retained");
    }
    assert.equal(fs.readFileSync(path.join(root, "valid/value.txt"), "utf8"), "value");
    assert(!fs.existsSync(path.join(root, "escape")));
  } finally { cleanup(root); }
});
