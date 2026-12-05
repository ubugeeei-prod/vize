// Pure forwarding controls: every "CLI" file is inert; spawnSync is mocked before import.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { syncBuiltinESMExports } from "node:module";
import childProcess from "node:child_process";
import { test } from "node:test";

const hook = new URL("./capture-spawn.mjs", import.meta.url);
for (const kind of ["whole-result","timeout-partial","throws","refuse-changed-args"]) {
  await test("capture forwards original semantics: " + kind, async (t) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-owned-capture-control-")));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const output = path.join(root,"output"); fs.mkdirSync(output);
    const executable = path.join(root,"target/ci/vize");
    const corsa = path.join(root,"node_modules/@typescript/typescript-linux-x64/lib/tsc");
    for (const file of [executable,corsa]) {
      fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file,"inert control fixture; never executes\n");
    }
    const oldRoot = process.env.VIZE_CAPTURE_ROOT, oldOutput = process.env.VIZE_CAPTURE_OUT;
    const original = childProcess.spawnSync;
    t.after(() => {
      childProcess.spawnSync = original; syncBuiltinESMExports();
      if (oldRoot === undefined) delete process.env.VIZE_CAPTURE_ROOT; else process.env.VIZE_CAPTURE_ROOT = oldRoot;
      if (oldOutput === undefined) delete process.env.VIZE_CAPTURE_OUT; else process.env.VIZE_CAPTURE_OUT = oldOutput;
    });
    process.env.VIZE_CAPTURE_ROOT = root; process.env.VIZE_CAPTURE_OUT = output;
    const args = ["check","src/**/*.vue","--format","json","--quiet","--show-virtual-ts","--corsa-path",corsa];
    const options = {cwd:path.join(root,"tests/_fixtures/_projects/typecheck-errors"),encoding:"utf8",timeout:120000,
      maxBuffer:128*1024*1024,env:{LANG:"C",LC_ALL:"C"}};
    const failure = Object.assign(new Error("owned mock timeout"),{code:"ETIMEDOUT"});
    const result = kind === "timeout-partial"
      ? {status:null,signal:"SIGTERM",error:failure,stdout:'{"partial":',stderr:"whole partial error\n"}
      : {status:1,signal:null,stdout:'{"files":[{"virtualTs":"whole original text 雪"}]}\n',stderr:"whole stderr\n"};
    let calls = 0;
    childProcess.spawnSync = function(command, originalArgs, originalOptions) {
      calls++;
      assert.equal(command,executable); assert.equal(originalArgs,args); assert.equal(originalOptions,options);
      if (kind === "throws") throw failure;
      return result;
    };
    syncBuiltinESMExports();
    await import(hook.href + "?owned-control=" + kind);
    if (kind === "refuse-changed-args") {
      assert.throws(() => childProcess.spawnSync(executable,["other"],options));
      assert.equal(calls,0);
    } else if (kind === "throws") {
      assert.throws(() => childProcess.spawnSync(executable,args,options),(error) => error === failure);
      assert.equal(JSON.parse(fs.readFileSync(path.join(output,"cli-process/throw.json"))).state,"threw");
    } else {
      assert.equal(childProcess.spawnSync(executable,args,options),result);
      assert.equal(fs.readFileSync(path.join(output,"cli-process/stdout.utf8"),"utf8"),result.stdout);
      assert.equal(fs.readFileSync(path.join(output,"cli-process/stderr.utf8"),"utf8"),result.stderr);
      const terminal = JSON.parse(fs.readFileSync(path.join(output,"cli-process/terminal.json")));
      assert.equal(terminal.status,result.status); assert.equal(terminal.signal,result.signal);
      assert.throws(() => childProcess.spawnSync(executable,args,options));
      assert.equal(calls,1);
    }
  });
}
