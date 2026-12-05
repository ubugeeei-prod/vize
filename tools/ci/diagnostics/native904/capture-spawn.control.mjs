// All produced-image files are inert. Mock spawnSync precedes observer import.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
const hook = new URL("./capture-spawn.mjs",import.meta.url);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
for (const kind of ["whole-forwarding","timeout-partial","original-throw","refuse-build","refuse-input"]) {
  await test("native forwarding ownership: "+kind,async(t) => {
    const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"vize-native904-owned-control-")));
    t.after(()=>fs.rmSync(temporary,{recursive:true,force:true}));
    const root=path.join(temporary,"source"),out=path.join(temporary,"output");
    fs.mkdirSync(root);fs.mkdirSync(out);fs.mkdirSync(path.join(out,"binaries"));
    const produced=path.join(out,"target/ci/examples/lint_history_observer");
    const executable=path.join(out,"original-evidence/lint_history_observer");
    const image=Buffer.alloc(20);Buffer.from([127,69,76,70,2,1]).copy(image);image.writeUInt16LE(62,18);
    for (const file of [produced,executable]) {
      fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,image);fs.chmodSync(file,0o755);
    }
    const plan=Array.from({length:904},(_,index)=>{
      const input=Buffer.from(JSON.stringify({id:"owned-"+index,source:"whole 雪 input"}));
      return {id:"owned/"+index,argv:["--current-api"],inputBase64:input.toString("base64"),inputSha256:sha(input)};
    });
    fs.writeFileSync(path.join(out,"planned-wires.json"),JSON.stringify(plan));
    const saved=Object.fromEntries(["VIZE_NATIVE_ROOT","VIZE_NATIVE_OUT","VIZE_NATIVE_PREBUILD_SHA256"].map((key)=>[key,process.env[key]]));
    const original=childProcess.spawnSync;
    t.after(()=>{
      childProcess.spawnSync=original;syncBuiltinESMExports();
      for(const [key,value] of Object.entries(saved))if(value===undefined)delete process.env[key];else process.env[key]=value;
    });
    process.env.VIZE_NATIVE_ROOT=root;process.env.VIZE_NATIVE_OUT=out;process.env.VIZE_NATIVE_PREBUILD_SHA256=sha(image);
    const buildArgs=["build","--locked","--profile","ci","-p","vize_patina","--example","lint_history_observer","--message-format=json-render-diagnostics"];
    const buildOptions={cwd:root,timeout:300000,maxBuffer:32*1024*1024,env:{CARGO_TARGET_DIR:path.join(out,"target"),CARGO_INCREMENTAL:"0"}};
    const artifact={reason:"compiler-artifact",target:{name:"lint_history_observer",kind:["example"],
      src_path:path.join(root,"crates/vize_patina/examples/lint_history_observer/main.rs")},
      executable:produced,features:[],profile:{test:false},fresh:true};
    const buildResult={status:0,signal:null,stdout:Buffer.from(JSON.stringify(artifact)+"\n"),stderr:Buffer.alloc(0)};
    const failure=Object.assign(new Error("owned mock timeout"),{code:"ETIMEDOUT"});
    const result=kind==="timeout-partial"
      ? {status:null,signal:"SIGTERM",error:failure,stdout:Buffer.from([0,127,255]),stderr:Buffer.from("partial error\n")}
      : {status:1,signal:null,stdout:Buffer.from("whole output 雪\n"),stderr:Buffer.from([0,255,1])};
    let calls=0,expectedArgs,expectedOptions;
    childProcess.spawnSync=function(command,args,options){
      calls++;
      if(command==="cargo"){assert.equal(args,buildArgs);assert.equal(options,buildOptions);return buildResult;}
      assert.equal(command,executable);assert.equal(args,expectedArgs);assert.equal(options,expectedOptions);
      if(kind==="original-throw")throw failure;
      return result;
    };
    syncBuiltinESMExports();await import(hook.href+"?owned-control="+kind);
    if(kind==="refuse-build"){
      assert.throws(()=>childProcess.spawnSync("cargo",["build","wrong"],buildOptions));
      assert.equal(calls,0);
      assert.equal(JSON.parse(fs.readFileSync(path.join(out,"original-processes.jsonl"),"utf8").split("\n")[0]).kind,"original-request-before-validation");
      return;
    }
    assert.equal(childProcess.spawnSync("cargo",buildArgs,buildOptions),buildResult);
    const passes=kind==="whole-forwarding"?4:1;
    for(let index=0;index<passes;index++){
      expectedArgs=[index<2?"--current-api":"--native-current-api"];
      expectedOptions={input:Buffer.from(plan[0].inputBase64,"base64"),cwd:path.join(root,"crates/vize_patina"),timeout:30000,maxBuffer:8*1024*1024};
      if(kind==="refuse-input"){
        expectedOptions.input=Buffer.from("unreviewed input");
        assert.throws(()=>childProcess.spawnSync(executable,expectedArgs,expectedOptions));assert.equal(calls,1);break;
      }
      if(kind==="original-throw"){
        assert.throws(()=>childProcess.spawnSync(executable,expectedArgs,expectedOptions),(error)=>error===failure);break;
      }
      assert.equal(childProcess.spawnSync(executable,expectedArgs,expectedOptions),result);
    }
    const events=fs.readFileSync(path.join(out,"original-processes.jsonl"),"utf8").trim().split("\n").map((line)=>JSON.parse(line));
    const returned=events.filter((row)=>row.kind==="original-fixture"&&row.state==="returned");
    if(!["refuse-input","original-throw"].includes(kind)){
      assert.equal(returned.length,passes);
      for(const row of returned){
        assert.deepEqual(Buffer.from(row.stdoutBase64,"base64"),result.stdout);
        assert.deepEqual(Buffer.from(row.stderrBase64,"base64"),result.stderr);
        assert.equal(row.status,result.status);assert.equal(row.signal,result.signal);
      }
    }else if(kind==="original-throw")assert.equal(events.filter((row)=>row.state==="threw").length,1);
  });
}
await test("wire planner is source-read-only and refuses subprocesses",async(t)=>{
  const temporary=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"vize-native904-plan-control-")));
  t.after(()=>fs.rmSync(temporary,{recursive:true,force:true}));
  const module=path.join(temporary,"tests/differential/linter-api.ts");
  fs.mkdirSync(path.dirname(module),{recursive:true});
  fs.writeFileSync(path.join(temporary,"package.json"),'{"type":"module"}\n');
  const entry=new URL("./prepare-plan.mjs",import.meta.url);
  const positive=path.join(temporary,"positive.json");
  fs.writeFileSync(module,'export function loadLinterManifest(){return {cases:Array.from({length:904},(_,i)=>({id:"owned/"+i,argv:["--current-api"],input:Buffer.from("owned input"),expected:Buffer.from("owned expected")}))};}\n');
  const good=childProcess.spawnSync(process.execPath,[entry.pathname,temporary,positive],{encoding:"utf8"});
  assert.equal(good.status,0,good.stderr);assert.equal(JSON.parse(fs.readFileSync(positive)).length,904);
  const refused=path.join(temporary,"refused.json");
  fs.writeFileSync(module,'import {spawnSync} from "node:child_process"; export function loadLinterManifest(){spawnSync("/owned/nonexistent/never-executes");return {cases:[]};}\n');
  const bad=childProcess.spawnSync(process.execPath,[entry.pathname,temporary,refused],{encoding:"utf8"});
  assert.notEqual(bad.status,0);assert.match(bad.stderr,/Read-only original loader attempted a subprocess: spawnSync/);
  assert.equal(fs.existsSync(refused),false);
});
