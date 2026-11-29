import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  discoverChild,
  existingChildren,
  parseProcStat,
  procLimits,
  sampleChild,
} from "./support/vue-tsc-process-facts.ts";
import {
  createVueTscProcessObserver,
  observerLimits,
  retainProcFrame,
} from "./support/vue-tsc-process-observer.ts";

function listing(root: string, parent: number, pids: number[]) {
  const task = path.join(root, String(parent), "task", String(parent));
  fs.mkdirSync(task, { recursive: true });
  fs.writeFileSync(path.join(task, "children"), pids.join(" "));
}

function actor(
  root: string,
  pid: number,
  parent: number,
  start: string,
  argv: string[],
  cwd: string,
) {
  const directory = path.join(root, String(pid));
  fs.mkdirSync(directory, { recursive: true });
  const fields = Array.from({ length: 50 }, () => "0");
  fields[0] = "S";
  fields[1] = String(parent);
  fields[11] = "11";
  fields[12] = "12";
  fields[17] = "1";
  fields[19] = start;
  fields[20] = "4096";
  fields[21] = "32";
  fs.writeFileSync(
    path.join(directory, "stat"),
    `${pid} (authored (fixture) task) ${fields.join(" ")}\n`,
  );
  fs.writeFileSync(path.join(directory, "cmdline"), argv.join("\0") + "\0");
  fs.writeFileSync(
    path.join(directory, "status"),
    "State:\tS (sleeping)\nVmRSS:\t128 kB\nThreads:\t1\n",
  );
  fs.writeFileSync(path.join(directory, "schedstat"), "10000000 20000000 3\n");
  fs.writeFileSync(path.join(directory, "wchan"), "authored_wait\n");
  for (const [name, target] of [
    ["exe", process.execPath],
    ["cwd", cwd],
  ]) {
    fs.rmSync(path.join(directory, name), { force: true });
    fs.symlinkSync(target, path.join(directory, name));
  }
  listing(root, pid, []);
  return directory;
}

// A short authored Node child only. On non-Linux hosts its proc files are
// explicitly synthetic; Linux controls use the real /proc for observation.
if (process.argv[2] === "observer-child") {
  const [root, mode] = process.argv.slice(3);
  actor(root, process.pid, process.ppid, String(Date.now()), process.argv, process.cwd());
  listing(root, process.ppid, [process.pid]);
  process.stdout.write("authored stdout\n");
  process.stderr.write("authored stderr\n");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, mode === "timeout" ? 3000 : 200);
  process.exit(mode === "2" ? 2 : 0);
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vue-tsc-process-facts-"));
  const cwd = path.join(root, "cwd");
  fs.mkdirSync(cwd);
  const expected = {
    parent: 100,
    executable: process.execPath,
    argv: ["provider.js", "--noEmit"],
    cwd,
  };
  listing(root, 100, []);
  return { root, cwd, expected, close: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("proc stat preserves integer units and handles spaces and parentheses in comm", () => {
  const f = fixture();
  try {
    const directory = actor(f.root, 200, 100, "123", [process.execPath, ...f.expected.argv], f.cwd);
    const value = parseProcStat(fs.readFileSync(path.join(directory, "stat"), "utf8"));
    assert.deepEqual(value.counters, {
      userTicks: "11",
      systemTicks: "12",
      threads: "1",
      startTicks: "123",
      virtualBytes: "4096",
      rssPages: "32",
    });
    for (const raw of ["", "200 (missing)", "200 (x) S 100", value.raw.replace(" 123 ", " -1 ")])
      assert.throws(() => parseProcStat(raw));
  } finally {
    f.close();
  }
});

test("discovery refuses foreign parent, command, executable, cwd and pre-existing identities", () => {
  const f = fixture();
  try {
    const expected = f.expected;
    const directory = actor(f.root, 200, 100, "123", [process.execPath, ...expected.argv], f.cwd);
    listing(f.root, 100, [200]);
    const target = { pid: 200, parent: 100, startTicks: "123" };
    assert.equal(discoverChild(f.root, expected, new Set()).matches.length, 1);
    assert.equal(sampleChild(f.root, target, expected).verified, true);
    assert.deepEqual(
      discoverChild(f.root, expected, existingChildren(f.root, 100).identities).matches,
      [],
    );
    listing(f.root, 99, [200]);
    for (const changed of [
      { ...expected, parent: 99 },
      { ...expected, argv: ["foreign.js"] },
      { ...expected, executable: directory },
      { ...expected, cwd: f.root },
    ])
      assert.deepEqual(discoverChild(f.root, changed, new Set()).matches, []);
    for (const field of ["exe", "cwd"]) {
      const original = fs.readlinkSync(path.join(directory, field));
      fs.rmSync(path.join(directory, field));
      fs.symlinkSync(f.root, path.join(directory, field));
      assert.deepEqual(discoverChild(f.root, expected, new Set()).matches, []);
      assert.equal(sampleChild(f.root, target, expected).verified, false);
      fs.rmSync(path.join(directory, field));
      fs.symlinkSync(original, path.join(directory, field));
    }
    fs.writeFileSync(path.join(directory, "cmdline"), "foreign\0");
    assert.equal(sampleChild(f.root, target, expected).verified, false);
    fs.writeFileSync(
      path.join(directory, "cmdline"),
      [process.execPath, ...expected.argv].join("\0") + "\0",
    );
    actor(f.root, 201, 100, "124", [process.execPath, ...expected.argv], f.cwd);
    listing(f.root, 100, [200, 201]);
    assert.equal(discoverChild(f.root, expected, new Set()).matches.length, 2);
    listing(f.root, 100, [200, 202]);
    assert.equal(existingChildren(f.root, 100).complete, false);
  } finally {
    f.close();
  }
});

test("sampled trees bind PID/start identity and refuse foreign descendant relations", () => {
  const f = fixture();
  try {
    actor(f.root, 200, 100, "123", [], f.cwd);
    actor(f.root, 201, 200, "124", [], f.cwd);
    listing(f.root, 200, [201]);
    const target = { pid: 200, parent: 100, startTicks: "123" };
    const valid = sampleChild(f.root, target);
    assert.equal(valid.verified, true);
    assert.deepEqual(
      valid.nodes.map((node) => node.identity.pid),
      [200, 201],
    );
    assert.equal(valid.nodes[0].schedstat, "10000000 20000000 3\n");
    actor(f.root, 201, 999, "124", [], f.cwd);
    const foreign = sampleChild(f.root, target);
    assert.deepEqual(
      foreign.nodes.map((node) => node.identity.pid),
      [200],
    );
    assert.equal(foreign.gaps[0].unavailable, "ForeignDescendant");
    actor(f.root, 201, 200, "122", [], f.cwd);
    assert.equal(sampleChild(f.root, target).gaps[0].unavailable, "ForeignDescendant");
    actor(f.root, 200, 100, "999", [], f.cwd);
    assert.equal(sampleChild(f.root, target).verified, false);
    assert.deepEqual(sampleChild(f.root, target).nodes, []);
  } finally {
    f.close();
  }
});

test("vanished/oversized proc facts stay gaps and process trees stay bounded", () => {
  const f = fixture();
  try {
    const directory = actor(f.root, 200, 100, "123", [], f.cwd);
    const target = { pid: 200, parent: 100, startTicks: "123" };
    fs.rmSync(path.join(directory, "wchan"));
    fs.writeFileSync(path.join(directory, "status"), "x".repeat(procLimits.text + 1));
    const partial = sampleChild(f.root, target);
    assert.equal(partial.verified, true);
    assert.equal(partial.nodes[0].status, null);
    assert.equal(partial.nodes[0].wchan, null);
    assert.equal(partial.gaps.length, 2);
    const pids = Array.from({ length: 30 }, (_, index) => 201 + index);
    for (const pid of pids) actor(f.root, pid, 200, "124", [], f.cwd);
    listing(f.root, 200, pids);
    const bounded = sampleChild(f.root, target);
    assert.equal(bounded.nodes.length, procLimits.nodes);
    assert.equal(bounded.truncated, true);
    fs.rmSync(path.join(directory, "stat"));
    assert.equal(sampleChild(f.root, target).verified, false);
  } finally {
    f.close();
  }
});

test("task discovery stops at its fixed directory bound and reports truncation", () => {
  const f = fixture();
  try {
    for (let index = 0; index <= procLimits.tasks; index++) {
      const task = path.join(f.root, "100/task", String(1000 + index));
      fs.mkdirSync(task);
      fs.writeFileSync(path.join(task, "children"), "");
    }
    assert.equal(discoverChild(f.root, f.expected, new Set()).truncated, true);
    assert.equal(existingChildren(f.root, 100).complete, false);
  } finally {
    f.close();
  }
});

test("one shared worker observes authored child calls while spawnSync blocks without changing their results", async () => {
  const f = fixture();
  const procRoot = process.platform === "linux" ? "/proc" : f.root;
  const monitor = createVueTscProcessObserver(procRoot);
  listing(f.root, process.pid, []);
  const threads = new Set<number>();
  try {
    for (const mode of ["0", "2", "timeout"]) {
      const argv = [fileURLToPath(import.meta.url), "observer-child", f.root, mode];
      const output = path.join(f.root, "capture-" + mode);
      fs.mkdirSync(output);
      const config = {
        parent: process.pid,
        executable: process.execPath,
        argv,
        cwd: process.cwd(),
        output,
        captureRoot: f.root,
        captureName: "authored-" + mode,
      };
      const options = { encoding: "utf8" as const, timeout: mode === "timeout" ? 350 : 10_000 };
      const control = spawnSync(process.execPath, argv, options);
      const observation = monitor.begin(config);
      observation.start();
      const actual = spawnSync(process.execPath, argv, options);
      const summary = observation.finish(actual.pid);
      const outcome = (r: typeof actual) => ({
        status: r.status,
        signal: r.signal,
        stdout: r.stdout,
        stderr: r.stderr,
        error: (r.error as NodeJS.ErrnoException | undefined)?.code,
      });
      assert.deepEqual(outcome(actual), outcome(control));
      assert.equal(summary.availability, "sampled", JSON.stringify(summary));
      assert.ok(BigInt(summary.spawnCallReturnedNs!) > BigInt(summary.spawnCallEnteredNs!));
      const lifecycle = JSON.parse(
        fs.readFileSync(path.join(output, "vue-tsc-lifecycle.json"), "utf8"),
      );
      threads.add(lifecycle.observerThreadId);
      const frames = fs
        .readFileSync(path.join(output, "vue-tsc-proc-samples.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      assert.equal(lifecycle.pidReconciled, true);
      assert.equal(lifecycle.resultPid, actual.pid);
      assert.equal(lifecycle.terminalWait4Rusage, null);
      assert.equal(lifecycle.killIssuedAt, null);
      assert.equal(lifecycle.continuousObservation, false);
      assert.ok(
        frames.every(
          (frame) => frame.invocationId === summary.invocationId && frame.target.pid === actual.pid,
        ),
      );
      assert.ok(
        frames.some(
          (frame) =>
            frame.verified && BigInt(frame.observedFinishNs) < BigInt(summary.spawnCallReturnedNs!),
        ),
      );
      assert.ok(frames.length <= observerLimits.frames);
      assert.ok(
        fs.statSync(path.join(output, "vue-tsc-proc-samples.jsonl")).size <=
          observerLimits.sampleBytes,
      );
    }
    assert.equal(threads.size, 1);
  } finally {
    await monitor.close();
    f.close();
  }
});

test("bounded UTF8 frames retain the first and latest complete observations", () => {
  const frames: string[] = [];
  let dropped = 0;
  for (let index = 0; index < 1000; index++)
    dropped += retainProcFrame(frames, JSON.stringify({ index }) + "\n").dropped;
  assert.equal(frames.length, observerLimits.frames);
  assert.equal(dropped, 936);
  assert.deepEqual(
    frames.map((frame) => JSON.parse(frame).index),
    [0, ...Array.from({ length: 63 }, (_, i) => 937 + i)],
  );
  const before = [...frames];
  assert.deepEqual(retainProcFrame(frames, "雪".repeat(10923)), { accepted: false, dropped: 1 });
  assert.deepEqual(frames, before);
  assert.ok(Buffer.byteLength(frames.join("")) <= observerLimits.sampleBytes);
});

test("observer unavailability and a wrong returned PID cannot acquire child attribution", async () => {
  const f = fixture();
  const monitor = createVueTscProcessObserver(f.root);
  listing(f.root, process.pid, []);
  try {
    const argv = [fileURLToPath(import.meta.url), "observer-child", f.root, "0"];
    const base = {
      parent: process.pid,
      executable: process.execPath,
      argv,
      cwd: process.cwd(),
      captureRoot: f.root,
      captureName: "authored-unavailable",
    };
    const missing = monitor.begin({ ...base, output: path.join(f.root, "missing") });
    missing.start();
    const result = spawnSync(process.execPath, argv, { encoding: "utf8", timeout: 10_000 });
    assert.equal(result.status, 0);
    assert.equal(missing.finish(result.pid).availability, "UNKNOWN");
    const output = path.join(f.root, "capture");
    fs.mkdirSync(output);
    const wrong = monitor.begin({ ...base, output });
    wrong.start();
    const actual = spawnSync(process.execPath, argv, { encoding: "utf8", timeout: 10_000 });
    assert.equal(actual.status, 0);
    assert.equal(wrong.finish(actual.pid + 1).availability, "UNKNOWN");
    const lifecycle = JSON.parse(
      fs.readFileSync(path.join(output, "vue-tsc-lifecycle.json"), "utf8"),
    );
    assert.equal(lifecycle.pidReconciled, false);
    assert.ok(lifecycle.gaps.includes("ResultPidMismatch"));
  } finally {
    await monitor.close();
    f.close();
  }
});

test("observer writer failure remains UNKNOWN without changing a passing child", async () => {
  const f = fixture();
  const monitor = createVueTscProcessObserver(f.root);
  listing(f.root, process.pid, []);
  try {
    const output = path.join(f.root, "capture");
    fs.mkdirSync(output);
    fs.mkdirSync(path.join(output, "vue-tsc-proc-samples.jsonl"));
    const argv = [fileURLToPath(import.meta.url), "observer-child", f.root, "0"];
    const observation = monitor.begin({
      parent: process.pid,
      executable: process.execPath,
      argv,
      cwd: process.cwd(),
      output,
      captureRoot: f.root,
      captureName: "authored-writer",
    });
    observation.start();
    const result = spawnSync(process.execPath, argv, { encoding: "utf8", timeout: 10_000 });
    assert.equal(result.status, 0);
    assert.equal(observation.finish(result.pid).availability, "UNKNOWN");
  } finally {
    await monitor.close();
    f.close();
  }
});
