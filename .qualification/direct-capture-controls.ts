/** Real Node actors only; no product ELF/build/timing observations. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { observationEnvironment } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { captureDirect, assertCaptureComplete } from "./direct-capture.ts";
import { Budget, Lifetime } from "./shipping-budget.ts";
const root = path.resolve(process.argv[2] ?? "evidence/direct-capture-controls");
fs.mkdirSync(root, { recursive: true });
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vize-shipping-control-"));
const bytes = Buffer.from([0xff, 0, 0xfe, 10]);
const env = observationEnvironment(1);
let controls = 0;
async function actor(name: string, code: string, capMs = 5000) {
  const owner = new Lifetime(Budget.control(20000), path.join(root, name, "lifetime"));
  try {
    return await captureDirect({
      binary: process.execPath,
      args: ["--input-type=module", "-e", code],
      cwd,
      env,
      directory: path.join(root, name, "raw"),
      mode: "direct-native",
      owner,
      capMs,
    });
  } finally {
    owner.dispose();
  }
}
try {
  const emit = `process.stdout.write(Buffer.from(${JSON.stringify([...bytes])}));process.stderr.write(Buffer.from([253]));`;
  const exited = await actor("exit7", `${emit}process.exit(7)`);
  assertCaptureComplete(exited);
  assert.equal(exited.child.status, 7);
  assert.deepEqual(exited.stdout, bytes);
  assert.deepEqual(exited.stderr, Buffer.from([253]));
  assert.throws(() => new TextDecoder("utf-8", { fatal: true }).decode(exited.stdout));
  controls++;
  const signalled = await actor("signal", `${emit}process.kill(process.pid,'SIGTERM')`);
  assert.throws(() => assertCaptureComplete(signalled));
  assert.equal(signalled.child.signal, "SIGTERM");
  assert.deepEqual(signalled.stdout, bytes);
  controls++;
  const expired = await actor("partial-timeout", `${emit}setInterval(()=>{},1000)`, 400);
  assert.throws(() => assertCaptureComplete(expired));
  assert.equal(expired.groupQuiescent, true);
  assert.ok(expired.forced);
  assert.deepEqual(expired.stdout, bytes);
  assert.deepEqual(expired.stderr, Buffer.from([253]));
  controls++;
  const heartbeat = path.join(cwd, "heartbeat.txt");
  const descendant = `require('node:fs').appendFileSync(${JSON.stringify(heartbeat)},'start');process.send('ready');setInterval(()=>require('node:fs').appendFileSync(${JSON.stringify(heartbeat)},'x'),20)`;
  const residual = await actor(
    "residual-group",
    `import{spawn}from'node:child_process';const c=spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:['ignore','ignore','ignore','ipc']});c.once('message',()=>{c.disconnect();c.unref()})`,
  );
  assert.throws(() => assertCaptureComplete(residual));
  assert.equal(residual.child.status, 0);
  assert.equal(residual.residualGroupAfterClose, true);
  assert.equal(residual.groupQuiescent, true);
  const before = fs.readFileSync(heartbeat);
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(fs.readFileSync(heartbeat), before);
  controls++;
  const moduleUrl = pathToFileURL(path.resolve(".qualification/direct-capture.ts")).href;
  const budgetUrl = pathToFileURL(path.resolve(".qualification/shipping-budget.ts")).href;
  const inner = path.join(root, "controller-signal-inner");
  const controller = await actor(
    "controller-signal",
    `import{captureDirect}from${JSON.stringify(moduleUrl)};import{Budget,Lifetime}from${JSON.stringify(budgetUrl)};const owner=new Lifetime(Budget.control(10000),${JSON.stringify(path.join(inner, "lifetime"))},true);setTimeout(()=>process.kill(process.pid,'SIGTERM'),600);try{await captureDirect({binary:process.execPath,args:['-e',${JSON.stringify(`${emit}setInterval(()=>{},1000)`)}],cwd:process.cwd(),env:process.env,directory:${JSON.stringify(path.join(inner, "raw"))},mode:'direct-native',owner})}finally{owner.dispose()}`,
  );
  assert.equal(controller.child.status, 1);
  assert.deepEqual(fs.readFileSync(path.join(inner, "raw/stdout.bin")), bytes);
  const terminal: unknown = JSON.parse(
    fs.readFileSync(path.join(inner, "raw/native-outcome.json"), "utf8"),
  );
  assert.ok(
    terminal &&
      typeof terminal === "object" &&
      "forced" in terminal &&
      "groupQuiescent" in terminal,
  );
  assert.equal(terminal.forced, "controller SIGTERM");
  assert.equal(terminal.groupQuiescent, true);
  controls++;
  if (process.platform === "linux") {
    const owner = new Lifetime(Budget.control(20000), path.join(root, "gnu-foreground/lifetime"));
    const heartbeat = path.join(cwd, "gnu-foreground-heartbeat.txt");
    const descendant = `require('node:fs').appendFileSync(${JSON.stringify(heartbeat)},'start');setInterval(()=>require('node:fs').appendFileSync(${JSON.stringify(heartbeat)},'x'),20)`;
    try {
      const run = await captureDirect({
        binary: process.execPath,
        args: [
          "--input-type=module",
          "-e",
          `import{spawn}from'node:child_process';process.stdout.write(Buffer.from(${JSON.stringify([...bytes])}));spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:'ignore'});setInterval(()=>{},1000)`,
        ],
        cwd,
        env,
        directory: path.join(root, "gnu-foreground/raw"),
        mode: "original-gnu",
        owner,
        capMs: 600,
      });
      assert.throws(() => assertCaptureComplete(run));
      assert.ok(run.supervisor.args.includes("--foreground"));
      assert.equal(run.groupQuiescent, true);
      assert.ok(run.forced);
      assert.deepEqual(run.stdout, bytes);
      const before = fs.readFileSync(heartbeat);
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
      assert.deepEqual(
        fs.readFileSync(heartbeat),
        before,
        "foreground timeout keeps all inherited writers in the owned group",
      );
      controls++;
    } finally {
      owner.dispose();
    }
  }
  fs.writeFileSync(
    path.join(root, "complete.json"),
    JSON.stringify(
      {
        controls,
        directRawFd: true,
        invalidUtf8Retained: true,
        residualGroupsQuiescent: true,
        originalOutcomesBeforeDecode: true,
        actualPartialTimeoutAndControllerSignal: true,
        productInvocations: 0,
        rustBuilds: 0,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(JSON.stringify({ controls, productInvocations: 0, rustBuilds: 0 }));
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}
