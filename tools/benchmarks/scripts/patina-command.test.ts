import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { assertFreshTarget, captureProcessOutputs, retainedCommand } from "./patina-command.ts";
import type { CapturedOutput, CommandEvidence } from "./patina-command.ts";

test("command output retains exact UTF-8 bytes and exit metadata", () => {
  const out = mkdtempSync(join(tmpdir(), "patina-command-valid-"));
  const records: CommandEvidence[] = [];
  try {
    const result = retainedCommand(out, "valid", [process.execPath, "-e", 'process.stdout.write("雪😀"); process.stderr.write("stderr");'], { cwd: out, env: process.env, deadlineAtMs: Date.now() + 30_000 }, (row) => records.push(row));
    assert.equal(result.status, 0); assert.equal(result.stdout, "雪😀"); assert.equal(result.stderr, "stderr");
    assert.equal(records.length, 1);
    assert.deepEqual(readFileSync(join(out, "valid.stdout.bin")), Buffer.from("雪😀"));
    assert.deepEqual(readFileSync(join(out, "valid.stderr.bin")), Buffer.from("stderr"));
  } finally { rmSync(out, { recursive: true }); }
});

test("malformed child bytes fail only after raw output and nonzero status are retained", () => {
  const out = mkdtempSync(join(tmpdir(), "patina-command-invalid-"));
  const records: CommandEvidence[] = [];
  try {
    assert.throws(() => retainedCommand(out, "malformed", [process.execPath, "-e", 'process.stdout.write(Uint8Array.from([255])); process.stderr.write("raw"); process.exitCode=17;'], { cwd: out, env: process.env, deadlineAtMs: Date.now() + 30_000 }, (row) => records.push(row)), TypeError);
    assert.equal(records.length, 1);
    const row = records[0]; assert(row);
    assert.equal(row.status, 17); assert.equal(row.signal, null); assert.equal(row.error, null);
    assert.deepEqual(readFileSync(join(out, "malformed.stdout.bin")), Buffer.from([255]));
    assert.deepEqual(readFileSync(join(out, "malformed.stderr.bin")), Buffer.from("raw"));
    assert.deepEqual(JSON.parse(readFileSync(join(out, "malformed.command.json"), "utf8")), row);
  } finally { rmSync(out, { recursive: true }); }
});

test("clean build targets reject existing directories instead of silently reusing them", () => {
  const root = mkdtempSync(join(tmpdir(), "patina-target-"));
  const target = join(root, "target");
  try {
    assertFreshTarget(target); mkdirSync(target); assert.throws(() => assertFreshTarget(target));
  } finally { rmSync(root, { recursive: true }); }
});

test("all produced raw reports survive transport, partial and malformed-output failures", () => {
  const root = mkdtempSync(join(tmpdir(), "patina-produced-output-"));
  try {
    for (const scenario of [
      { id: "invalid-utf8", first: true, status: 17, invalidUtf8: true },
      { id: "nonzero-partial", first: false, status: 17, invalidUtf8: false },
      { id: "malformed-first", first: true, status: 0, invalidUtf8: false },
      { id: "missing-first", first: false, status: 0, invalidUtf8: false },
    ]) {
      const out = join(root, scenario.id); mkdirSync(out);
      const source = join(out, "source"); mkdirSync(source);
      const records: CommandEvidence[] = [];
      let captured: CapturedOutput[] = [];
      const program = `const fs=require('node:fs'),path=require('node:path');
const root=process.argv[1],scenario=JSON.parse(process.argv[2]);
if(scenario.first)fs.writeFileSync(path.join(root,'first.json'),'{malformed');
fs.writeFileSync(path.join(root,'second.json'),'second raw report');
fs.mkdirSync(path.join(root,'criterion','case','run','new'),{recursive:true});
fs.writeFileSync(path.join(root,'criterion','case','run','new','sample.json'),'raw sample before failure');
process.stdout.write(scenario.invalidUtf8?Uint8Array.from([255]):'visible stdout');
process.stderr.write('original stderr');process.exitCode=scenario.status;`;
      let failure: unknown;
      try {
        const child = retainedCommand(out, "process", [process.execPath, "-e", program, source, JSON.stringify(scenario)], { cwd: out, env: process.env, deadlineAtMs: Date.now() + 30_000 }, (record) => records.push(record), () => {
          captured = captureProcessOutputs(out, "process", [
            { source: join(source, "first.json"), name: "first.json" },
            { source: join(source, "second.json"), name: "second.json" },
            { source: join(source, "criterion"), name: "criterion" },
          ]);
        });
        assert.equal(child.status, 0, "original process status");
        const first = captured[0]; assert(first?.available, "first original report missing");
        JSON.parse(readFileSync(first.retained, "utf8"));
      } catch (error: unknown) { failure = error; }
      assert(failure instanceof Error, "a malformed/failed producer must fail closed");
      if (scenario.invalidUtf8) assert(failure instanceof TypeError);
      else if (scenario.status !== 0 || !scenario.first) assert(failure instanceof assert.AssertionError);
      else assert(failure instanceof SyntaxError);
      assert.equal(records.length, 1); assert.equal(records[0]?.status, scenario.status);
      assert.equal(captured.length, 3);
      const first = captured[0], second = captured[1], criterion = captured[2]; assert(first && second && criterion);
      assert.equal(first.available, scenario.first);
      if (scenario.first) assert.equal(readFileSync(first.retained, "utf8"), "{malformed");
      assert.equal(readFileSync(second.retained, "utf8"), "second raw report");
      assert.equal(readFileSync(join(criterion.retained, "case/run/new/sample.json"), "utf8"), "raw sample before failure");
      assert.deepEqual(readFileSync(join(out, "process.stdout.bin")), scenario.invalidUtf8 ? Buffer.from([255]) : Buffer.from("visible stdout"));
      assert.equal(readFileSync(join(out, "process.stderr.bin"), "utf8"), "original stderr");
    }
  } finally { rmSync(root, { recursive: true }); }
});

test("one failed output copy still attempts later reports and retains the original process failure", () => {
  const out = mkdtempSync(join(tmpdir(), "patina-output-copy-failure-"));
  try {
    const source = join(out, "source"); mkdirSync(source);
    const retained = join(out, "process-outputs"); mkdirSync(retained);
    writeFileSync(join(retained, "first.json"), "preserved earlier file");
    const program = `const fs=require('node:fs'),path=require('node:path'),root=process.argv[1];
fs.writeFileSync(path.join(root,'first.json'),'first raw report');
fs.writeFileSync(path.join(root,'second.json'),'second raw report');
fs.mkdirSync(path.join(root,'criterion'),{recursive:true});
fs.writeFileSync(path.join(root,'criterion','sample.json'),'raw sample');
process.stdout.write('stdout before exit');process.exitCode=17;`;
    const records: CommandEvidence[] = [];
    assert.throws(() => retainedCommand(out, "process", [process.execPath, "-e", program, source], { cwd: out, env: process.env, deadlineAtMs: Date.now() + 30_000 }, (record) => records.push(record), () => {
      captureProcessOutputs(out, "process", [
        { source: join(source, "first.json"), name: "first.json" },
        { source: join(source, "second.json"), name: "second.json" },
        { source: join(source, "criterion"), name: "criterion" },
      ]);
    }), (error: unknown) => {
      assert(error instanceof AggregateError);
      const original: unknown = error.errors[0];
      assert(original instanceof Error); assert.match(original.message, /status 17/);
      return true;
    });
    assert.equal(records[0]?.status, 17);
    assert.equal(readFileSync(join(retained, "first.json"), "utf8"), "preserved earlier file");
    assert.equal(readFileSync(join(retained, "second.json"), "utf8"), "second raw report");
    assert.equal(readFileSync(join(retained, "criterion/sample.json"), "utf8"), "raw sample");
    const outputs = JSON.parse(readFileSync(join(retained, "outputs.json"), "utf8")) as CapturedOutput[];
    assert.equal(outputs.length, 3); assert.match(outputs[0]?.error ?? "", /EEXIST/);
    assert.equal(outputs[1]?.error, null); assert.equal(outputs[2]?.error, null);
    assert.equal(readFileSync(join(out, "process.stdout.bin"), "utf8"), "stdout before exit");
  } finally { rmSync(out, { recursive: true }); }
});

test("a deadline retains live partial bytes and a started receipt before process-group cleanup", () => {
  const out = mkdtempSync(join(tmpdir(), "patina-command-timeout-"));
  const records: CommandEvidence[] = [];
  try {
    const program = `const fs=require('node:fs'),path=require('node:path'),root=process.argv[1];
fs.writeSync(1,'partial stdout before deadline');
const started=JSON.parse(fs.readFileSync(path.join(root,'timeout.command.json'),'utf8'));
if(started.state!=='running')throw new Error('started receipt was not persisted before launch');
if(fs.readFileSync(path.join(root,'timeout.stdout.bin'),'utf8')!=='partial stdout before deadline')throw new Error('stdout is not live file-backed output');
fs.writeSync(2,'started receipt and live spool verified');
const grandchild=require('node:child_process').spawn(process.execPath,['-e',
  "const fs=require('node:fs');process.on('SIGTERM',()=>{});setInterval(()=>fs.appendFileSync(process.argv[1],'x'),10);",
  path.join(root,'grandchild-heartbeat')],{stdio:'ignore',detached:false});
fs.writeFileSync(path.join(root,'grandchild-pid'),String(grandchild.pid));
process.on('SIGTERM',()=>{});setInterval(()=>{},1000);`;
    const started = Date.now();
    const result = retainedCommand(out, "timeout", [process.execPath, "-e", program, out], {
      cwd: out, env: process.env, deadlineAtMs: started + 2000, killGraceMs: 100,
    }, (record) => records.push(record));
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "partial stdout before deadline");
    assert.equal(result.stderr, "started receipt and live spool verified");
    assert.equal(records.length, 1);
    const record = records[0]; assert(record);
    assert.equal(record.timedOut, true); assert.equal(record.state, "completed");
    assert.equal(record.watchdog.groupCleanupAttempted, true);
    assert(Date.now() - started < 6000, "deadline cleanup did not finish within its reserved grace");
    assert.equal(readFileSync(join(out, "timeout.stdout.bin"), "utf8"), result.stdout);
    assert.equal(readFileSync(join(out, "timeout.stderr.bin"), "utf8"), result.stderr);
    const heartbeat = join(out, "grandchild-heartbeat"), bytes = statSync(heartbeat).size;
    assert(bytes > 0, "the descendant never actually ran");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    assert.equal(statSync(heartbeat).size, bytes, "the descendant survived the owned process-group deadline");
  } finally {
    const metadata = records[0]?.watchdog.metadata;
    const group = metadata !== null && typeof metadata === "object" && "processGroup" in metadata ? metadata.processGroup : null;
    if (typeof group === "number" && group > 1) {
      try { process.kill(-group, "SIGKILL"); }
      catch (error: unknown) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
    }
    rmSync(out, { recursive: true });
  }
});

test("zero and nonzero launchers with live inherited-output descendants stay failed until group cleanup", () => {
  for (const launcherStatus of [0, 17]) {
  const out = mkdtempSync(join(tmpdir(), "patina-command-residual-"));
  const records: CommandEvidence[] = [];
  try {
    const program = `const fs=require('node:fs'),path=require('node:path'),root=process.argv[1];
fs.writeSync(1,'launcher status '+process.argv[2]);
require('node:child_process').spawn(process.execPath,['-e',
"const fs=require('node:fs');process.on('SIGTERM',()=>{});fs.appendFileSync(process.argv[1],'x');setInterval(()=>{fs.appendFileSync(process.argv[1],'x');process.stdout.write('late descendant output');},10);",
path.join(root,'residual-heartbeat')],{stdio:'inherit',detached:false}).unref();
const heartbeat=path.join(root,'residual-heartbeat'),until=Date.now()+2000;
while(!fs.existsSync(heartbeat)&&Date.now()<until)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);
if(!fs.existsSync(heartbeat))throw new Error('the inherited-FD descendant did not start');
process.exit(Number(process.argv[2]));`;
    const child = retainedCommand(out, "residual", [process.execPath, "-e", program, out, String(launcherStatus)], {
      cwd: out, env: process.env, deadlineAtMs: Date.now() + 30_000, killGraceMs: 200,
    }, (record) => records.push(record));
    assert.notEqual(child.status, 0, "the launcher's zero status cannot publish incomplete output");
    const record = records[0]; assert(record);
    assert.match(record.error ?? "", /descendants|process.group/);
    const metadata = record.watchdog.metadata; assert(metadata !== null && typeof metadata === "object");
    assert("childStatus" in metadata && metadata.childStatus === launcherStatus);
    assert("residualDescendants" in metadata && metadata.residualDescendants === true);
    const raw = readFileSync(join(out, "residual.stdout.bin"));
    assert(raw.toString("utf8").startsWith("launcher status " + launcherStatus));
    const heartbeat = join(out, "residual-heartbeat");
    const before = statSync(heartbeat).size; assert(before > 0);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    assert.equal(statSync(heartbeat).size, before, "the inherited-FD descendant was left alive");
    assert.deepEqual(readFileSync(join(out, "residual.stdout.bin")), raw, "raw output changed after the helper returned");
  } finally {
    const metadata = records[0]?.watchdog.metadata;
    const group = metadata !== null && typeof metadata === "object" && "processGroup" in metadata ? metadata.processGroup : null;
    if (typeof group === "number" && group > 1) {
      try { process.kill(-group, "SIGKILL"); }
      catch (error: unknown) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
    }
    rmSync(out, { recursive: true });
  }
  }
});

test("an abnormal guardian exit cannot publish the original child's zero status", async () => {
  const out = mkdtempSync(join(tmpdir(), "patina-command-guardian-failure-"));
  const records: CommandEvidence[] = [];
  try {
    for (const name of ["patina-command.ts", "patina-command-worker.ts", "patina-profile-support.ts"]) {
      copyFileSync(fileURLToPath(new URL(name, import.meta.url)), join(out, name));
    }
    // Run the actual command and persist its real status, then inject an
    // abnormal guardian exit after that status was saved. The original
    // watchdog/helper copies remain byte-identical to the production files.
    writeFileSync(join(out, "patina-command-child.ts"), `
import { spawn } from 'node:child_process';
import { writeFileSync, renameSync } from 'node:fs';
const [path, argvText] = process.argv.slice(2), argv = JSON.parse(argvText);
process.stdin.setEncoding('utf8');
process.stdin.once('data', (handshake) => {
  if (handshake !== 'start\\n') throw new Error('missing actual owner handshake');
  process.stdin.destroy();
  const child = spawn(argv[0], argv.slice(1), {stdio:['ignore','inherit','inherit']});
  child.once('close', (status, signal) => {
    writeFileSync(path+'.tmp', JSON.stringify({childPid:child.pid,childStatus:status,childSignal:signal,error:null}));
    renameSync(path+'.tmp', path);
    process.exitCode = 17;
  });
});
`);
    const copied = await import(pathToFileURL(join(out, "patina-command.ts")).href) as { retainedCommand: typeof retainedCommand };
    const child = copied.retainedCommand(out, "guardian-failure", [process.execPath, "-e", 'process.stdout.write("actual child completed");'], {
      cwd: out, env: process.env, deadlineAtMs: Date.now() + 30_000,
    }, (record) => records.push(record));
    assert.notEqual(child.status, 0);
    assert.equal(child.stdout, "actual child completed");
    const row = records[0]; assert(row); assert.match(row.error ?? "", /exit status/);
    const metadata = row.watchdog.metadata; assert(metadata !== null && typeof metadata === "object");
    assert("childStatus" in metadata && metadata.childStatus === 0);
    assert("guardianStatus" in metadata && metadata.guardianStatus === 17);
    assert.equal(row.watchdog.status, 17);
  } finally { rmSync(out, { recursive: true }); }
});
