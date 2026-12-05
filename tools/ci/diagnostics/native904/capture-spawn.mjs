// Capture original synchronous Cargo/probe/fixture results without changing any invocation/result.
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
const root = fs.realpathSync(process.env.VIZE_NATIVE_ROOT);
const out = fs.realpathSync(process.env.VIZE_NATIVE_OUT);
const target = path.join(out,"target");
const evidence = path.join(out,"original-evidence");
const executable = path.join(evidence,"lint_history_observer");
const planned = JSON.parse(fs.readFileSync(path.join(out,"planned-wires.json")));
assert.equal(planned.length,904);
const source = "6449a22091f46b6dea6b5faad3c31d87625d657e";
const prebuildSha = process.env.VIZE_NATIVE_PREBUILD_SHA256;
assert.match(prebuildSha,/^[a-f0-9]{64}$/);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const write = (file, bytes) => {
  const fd = fs.openSync(file,"wx");
  try { fs.writeFileSync(fd,bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
};
const json = (file, value) => write(file,JSON.stringify(value,null,2)+"\n");
const append = (value) => {
  const fd = fs.openSync(path.join(out,"original-processes.jsonl"),"a");
  try { fs.writeFileSync(fd,JSON.stringify(value)+"\n"); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
};
const artifactPath = path.join(target,"ci/examples/lint_history_observer");
const buildArgs = ["build","--locked","--profile","ci","-p","vize_patina","--example","lint_history_observer","--message-format=json-render-diagnostics"];
let cargoSeen = false, imageSeen = false, serial = 0, fixtures = 0;
const original = childProcess.spawnSync;
childProcess.spawnSync = function(command,args,options) {
  const cargo = command === "cargo" && Array.isArray(args) && args[0] === "build";
  const observer = command === executable;
  if (!cargo && !observer) {
    const before={kind:"original-source-helper",state:"started",pid:process.pid,serial:serial++,
      source,command,args,cwd:options?.cwd,encoding:options?.encoding ?? "buffer",timeout:options?.timeout};
    append(before);
    try {
      const result=Reflect.apply(original,this,arguments);
      const stdout=Buffer.isBuffer(result.stdout)?result.stdout:Buffer.from(result.stdout??"");
      const stderr=Buffer.isBuffer(result.stderr)?result.stderr:Buffer.from(result.stderr??"");
      append({...before,state:"returned",status:result.status,signal:result.signal,
        error:result.error && {name:result.error.name,message:result.error.message,code:result.error.code},
        stdoutBase64:stdout.toString("base64"),stderrBase64:stderr.toString("base64"),
        stdoutSha256:sha(stdout),stderrSha256:sha(stderr)});
      return result;
    } catch(error) {append({...before,state:"threw",name:error.name,message:error.message});throw error;}
  }
  append({kind:"original-request-before-validation",state:"observed",pid:process.pid,source,command,args,
    cwd:options?.cwd,timeout:options?.timeout,maxBuffer:options?.maxBuffer,
    inputBase64:Buffer.isBuffer(options?.input)?options.input.toString("base64"):undefined,
    CARGO_TARGET_DIR:options?.env?.CARGO_TARGET_DIR,CARGO_INCREMENTAL:options?.env?.CARGO_INCREMENTAL});
  let before;
  if (cargo) {
    assert.equal(cargoSeen,false); cargoSeen = true;
    assert.deepEqual(args,buildArgs);
    assert.equal(options.cwd,root); assert.equal(options.timeout,300000);
    assert.equal(options.maxBuffer,32*1024*1024); assert.equal(options.encoding,undefined);
    assert.equal(options.env.CARGO_TARGET_DIR,target); assert.equal(options.env.CARGO_INCREMENTAL,"0");
    fs.mkdirSync(path.join(out,"original-cargo"));
    before = {kind:"original-cached-cargo",state:"started",source,command,args,cwd:options.cwd,
      timeout:options.timeout,maxBuffer:options.maxBuffer,prebuildDisclosed:true};
    json(path.join(out,"original-cargo/process.json"),before);
  } else {
    assert.equal(cargoSeen,true,"original builder must precede all original probes/fixtures");
    if (!imageSeen) {
      const image = fs.readFileSync(executable), info = fs.lstatSync(executable);
      assert.equal(info.isFile() && !info.isSymbolicLink(),true);
      assert.equal(info.mode & 0o7777,0o755); assert.equal(sha(image),prebuildSha);
      assert.deepEqual(image.subarray(0,6),Buffer.from([127,69,76,70,2,1]));
      write(path.join(out,"binaries/executed-observer"),image);
      fs.chmodSync(path.join(out,"binaries/executed-observer"),0o755);
      json(path.join(out,"executed-image-before.json"),{path:executable,sha256:sha(image),bytes:image.length,mode:info.mode&0o7777});
      imageSeen = true;
    }
    const probe = args.length===1 && ["--contract","--native-contract"].includes(args[0]);
    if (probe) {
      assert.equal(options.timeout,30000); assert.equal(options.maxBuffer,4*1024*1024);
      assert.equal(options.input,undefined); assert.equal(options.cwd,undefined);
      before = {kind:"original-probe",state:"started",serial:serial++,source,command,args};
    } else {
      const fixture = planned[Math.floor(fixtures/4)];
      assert.ok(fixture,"unexpected extra fixture execution");
      const position = fixtures%4, lane = position<2 ? "legacy" : "native";
      const expectedArgs = lane==="legacy" ? fixture.argv : ["--native-"+fixture.argv[0].slice(2)];
      assert.deepEqual(args,expectedArgs);
      assert.equal(Buffer.isBuffer(options.input),true);
      assert.equal(options.input.toString("base64"),fixture.inputBase64);
      assert.equal(sha(options.input),fixture.inputSha256);
      assert.equal(options.timeout,30000); assert.equal(options.maxBuffer,8*1024*1024);
      assert.equal(options.cwd,path.join(root,"crates/vize_patina"));
      before = {kind:"original-fixture",state:"started",serial:serial++,fixtureIndex:Math.floor(fixtures/4),
        id:fixture.id,lane,attempt:position%2+1,source,command,args,cwd:options.cwd,
        inputBase64:options.input.toString("base64"),inputSha256:sha(options.input),expectedExecutableSha256:prebuildSha};
      fixtures++;
    }
    append(before); // complete original input is durable before the native invocation
  }
  try {
    const result = Reflect.apply(original,this,arguments);
    const stdout = result.stdout ?? Buffer.alloc(0), stderr = result.stderr ?? Buffer.alloc(0);
    assert.equal(Buffer.isBuffer(stdout) && Buffer.isBuffer(stderr),true);
    const terminal = {...before,state:"returned",status:result.status,signal:result.signal,
      error:result.error && {name:result.error.name,message:result.error.message,code:result.error.code},
      stdoutBase64:stdout.toString("base64"),stderrBase64:stderr.toString("base64"),
      stdoutSha256:sha(stdout),stderrSha256:sha(stderr)};
    if (cargo) {
      write(path.join(out,"original-cargo/stdout.bin"),stdout);
      write(path.join(out,"original-cargo/stderr.bin"),stderr);
      json(path.join(out,"original-cargo/terminal.json"),terminal);
      if (!result.error && result.status===0 && result.signal===null) {
        const rows = stdout.toString().trim().split("\n").map((line)=>JSON.parse(line));
        const artifacts = rows.filter((row)=>row.reason==="compiler-artifact" && row.target.name==="lint_history_observer" && row.executable);
        assert.equal(artifacts.length,1);
        const artifact = artifacts[0];
        assert.equal(path.resolve(artifact.executable),artifactPath);
        assert.deepEqual(artifact.features,[]); assert.deepEqual(artifact.target.kind,["example"]);
        assert.equal(path.resolve(artifact.target.src_path),path.join(root,"crates/vize_patina/examples/lint_history_observer/main.rs"));
        assert.equal(artifact.profile.test,false); assert.equal(artifact.fresh,true,"original own build follows disclosed streamed prebuild");
        assert.equal(sha(fs.readFileSync(artifactPath)),prebuildSha);
        json(path.join(out,"original-cargo/selected-artifact.json"),artifact);
      }
    } else append(terminal);
    return result; // preserve the exact original result object and Buffer objects
  } catch (error) {
    const thrown = {...before,state:"threw",name:error.name,message:error.message};
    if (cargo) json(path.join(out,"original-cargo/throw.json"),thrown); else append(thrown);
    throw error;
  }
};
syncBuiltinESMExports();
