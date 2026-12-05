import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, readFileSync, rmSync, mkdirSync, writeFileSync, unlinkSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { preflight } from "./preflight.mjs";
import { execFileSync } from "node:child_process";
import { executor, sourceCustody, SOURCE_OWNERS, VERSION_COMMANDS } from "./custody.mjs";
import { CONTROL_FILES,controlArguments } from "./control-plan.mjs";
import { SOURCE_BASE } from "./contract.mjs";
const reviewed=JSON.parse(readFileSync(new URL("reviewed-head.json",import.meta.url),"utf8"));
const env={GITHUB_EVENT_NAME:"workflow_dispatch",CALLBACK_CONSTRUCTOR_PROFILE:"true",MARKUP_REUSE_PROFILE:"false",BASE_SHA:SOURCE_BASE,HEAD_SHA:reviewed.sha,DRIVER_SHA:"1".repeat(40),RUSTUP_TOOLCHAIN:"1.100.0",CARGO_INCREMENTAL:"0",CARGO_BUILD_JOBS:"8"};

test("owning dispatch preflight binds literal source/ref/schema/profile before any build",()=>{
  preflight(env,reviewed);
  for(const change of[{GITHUB_EVENT_NAME:"push"},{CALLBACK_CONSTRUCTOR_PROFILE:"false"},{MARKUP_REUSE_PROFILE:"true"},{BASE_SHA:reviewed.sha},{HEAD_SHA:SOURCE_BASE},{DRIVER_SHA:"branch-name"},{RUSTUP_TOOLCHAIN:"stable"},{CARGO_INCREMENTAL:"1"},{CARGO_BUILD_JOBS:"16"},{RUSTFLAGS:"-Copt-level=2"},{CARGO_PROFILE_CI_OPT_LTO:"off"},{CARGO_TARGET_I686_UNKNOWN_LINUX_GNU_LINKER:"other"}])assert.throws(()=>preflight({...env,...change},reviewed));
  assert.throws(()=>preflight(env,{sha:null,tree:null}));
});

test("raw command files and native exit2/failure/signal remain first-class evidence",()=>{
  const folder=realpathSync(mkdtempSync(path.join(tmpdir(),"constructor-driver-controls-")));
  const manifest={command_count:0};let saves=0;
  try {
    const run=executor(folder,manifest,()=>{saves++;});
    const result=run("expected-legacy",process.execPath,["-e","process.stdout.write('known legacy\\n');process.exit(2)"],folder,process.env,10000,[2]);
    assert.equal(result.status,2);assert.equal(result.stdout,"known legacy\n");
    assert.throws(()=>run("unexpected-exit",process.execPath,["-e","process.stderr.write('real failure\\n');process.exit(9)"],folder,process.env));
    assert.equal(readFileSync(path.join(folder,"unexpected-exit.stderr"),"utf8"),"real failure\n");
    assert.throws(()=>run("signal",process.execPath,["-e","process.kill(process.pid,'SIGTERM')"],folder,process.env));
    assert.throws(()=>run("missing-program",path.join(folder,"does-not-exist"),[],folder,process.env));
    const records=readFileSync(path.join(folder,"commands.jsonl"),"utf8").trim().split("\n").map(JSON.parse);
    assert.equal(records.length,8);assert.equal(manifest.command_count,4);assert(saves>=3);
    assert.deepEqual(records.filter(r=>r.phase==="end").map(r=>r.status),[2,9,null,null]);
    assert.equal(records.find(r=>r.label==="signal"&&r.phase==="end").signal,"SIGTERM");
    assert(records.find(r=>r.label==="missing-program"&&r.phase==="end").error.includes("ENOENT"));
    assert.throws(()=>run("expected-legacy",process.execPath,["-e","process.exit(0)"],folder,process.env),/EEXIST/u);
  }finally{rmSync(folder,{recursive:true,force:true});}
});

test("controller fixes all strata and preserves final custody before a complete report",()=>{
  const source=readFileSync(new URL("run.mjs",import.meta.url),"utf8");
  assert.match(source,/for\(const role of ROLES\)for\(const arch of ARCHES\)for\(const mode of MODES\)/u);
  assert.match(source,/CARGO_TARGET_DIR:target/u);assert.match(source,/cargo-home/u);
  assert.match(source,/variant\.executable,args/u);assert.match(source,/variantCustody\(variant,destination\)/u);
  assert.match(source,/pair<PAIRS/u);assert.match(source,/pair<MEMORY_PAIRS/u);
  assert(source.indexOf('guard("finally")')<source.indexOf('report(manifest,evidence)'));
  assert.match(source,/if\(finished&&!manifest\.failure&&!manifest\.final_custody_failure\)/u);
  assert.match(source,/checkCaptures\(\);guard\("after-observations"\)/u);
  assert.doesNotMatch(source,/filter\([^\n]*(?:elapsed|slower|ratio)|retry|--release|target-cpu/u);
});

test("owning Pkl and generated workflow retain literal inputs, actual32 target and always upload",()=>{
  const owner=new URL("../../../config/pkl/workflows/checks/pr-performance-observation.pkl",import.meta.url);
  const yaml=new URL("../../../../.github/workflows/pr-performance-observation.yml",import.meta.url);
  const pkl=readFileSync(owner,"utf8"),generated=readFileSync(yaml,"utf8");
  assert.match(generated,/^# DO NOT EDIT\. Generated from tools\/config\/pkl\/workflows\/checks\/pr-performance-observation\.pkl\./u);
  for(const text of[pkl,generated]) {
    assert.match(text,/callback_constructor_profile/u);assert.match(text,/x86_64-unknown-linux-gnu,i686-unknown-linux-gnu/u);
    assert.match(text,/bootstrap\.mjs/u);assert.match(text,/node driver\/tools\/benchmarks\/observers\/callback_constructor\/validate\.mjs/u);assert.match(text,/callback-constructor-evidence\//u);
    assert.match(text,/always\(\)/u);assert.match(text,/retention-days/u);
  }
  assert.deepEqual(CONTROL_FILES,["contract.test.mjs","driver.test.mjs","archive-contract.test.mjs","custody-extra.test.mjs","integration-contract.test.mjs"]);
  const provider=readFileSync(new URL("validate.mjs",import.meta.url),"utf8");assert.match(provider,/controlArguments\(owner\)/u);assert.match(provider,/run\([\s\S]*?"node-controls",[\s\S]*?process\.execPath,[\s\S]*?controlArguments\(owner\)/u);
  assert.deepEqual(controlArguments(path.dirname(new URL("validate.mjs",import.meta.url).pathname)),["--test",...CONTROL_FILES.map(file=>new URL(file,import.meta.url).pathname)]);
  const job=generated.slice(generated.indexOf("\n  callback-constructor:"));
  assert.match(job,/runs-on: blacksmith-16vcpu-ubuntu-2404/u);assert.doesNotMatch(job,/setup-wild|CARGO_PROFILE|actions\/cache/u);
  assert(job.indexOf("bootstrap.mjs")<job.indexOf("path: head"));
});


function sourceFixture(role) {
  const folder=realpathSync(mkdtempSync(path.join(tmpdir(),"constructor-source-custody-")));
  const root=path.join(folder,"repo"),evidence=path.join(folder,"evidence");mkdirSync(root);mkdirSync(evidence);
  const git=(...args)=>execFileSync("git",["-C",root,...args],{encoding:"utf8"}).trim();
  git("init","--quiet");
  for(const file of SOURCE_OWNERS[role]){mkdirSync(path.dirname(path.join(root,file)),{recursive:true});writeFileSync(path.join(root,file),`unit-source-owner:${file}\n`);}
  git("add",".");git("-c","user.name=Control Fixture","-c","user.email=control-fixture@example.invalid","commit","--quiet","--no-gpg-sign","-m","test: source owner fixture");
  const sha=git("rev-parse","HEAD"),tree=git("rev-parse","HEAD^{tree}"),manifest={command_count:0};
  return {folder,root,git,sha,tree,run:executor(evidence,manifest,()=>{})};
}

test("every role physically receipts rule semantics; only explicit reviewed head requires storage",()=>{
  assert.throws(()=>SOURCE_OWNERS.head.pop());
  for(const role of["driver","base","head"]){
    const f=sourceFixture(role);
    try{
      const before=sourceCustody(f.run,f.root,f.sha,`${role}-before`,false,f.tree,role);
      const after=sourceCustody(f.run,f.root,f.sha,`${role}-finally`,false,f.tree,role);
      assert.deepEqual(after,before);
      assert(before.owning_files.includes("crates/vize_patina/src/markup/rule.rs"));
      assert.equal(before.owning_files.includes("crates/vize_patina/src/markup/batch/storage.rs"),role==="head");
      assert.deepEqual(before.physical.map(row=>row.file),SOURCE_OWNERS[role]);
      assert.throws(()=>sourceCustody(f.run,f.root,f.sha,"missing-role",false,f.tree));
    }finally{rmSync(f.folder,{recursive:true,force:true});}
  }
});

test("missing, symlinked or physically mutated head storage cannot hide behind clean gitdiff",()=>{
  const relative="crates/vize_patina/src/markup/batch/storage.rs";
  for(const mutation of["missing","symlink","modified"]){
    const f=sourceFixture("head"),file=path.join(f.root,relative);
    try{
      sourceCustody(f.run,f.root,f.sha,`${mutation}-before`,false,f.tree,"head");
      f.git("update-index","--assume-unchanged",relative);
      if(mutation==="missing")unlinkSync(file);
      else if(mutation==="symlink"){
        const copy=path.join(f.folder,"same-bytes.rs");writeFileSync(copy,readFileSync(file));unlinkSync(file);symlinkSync(copy,file);
      }else writeFileSync(file,"physically changed storage despite unchanged index\n");
      assert.equal(f.git("diff","HEAD","--name-only"),"","fixture must defeat the broad gitdiff guard");
      assert.throws(()=>sourceCustody(f.run,f.root,f.sha,`${mutation}-finally`,false,f.tree,"head"));
    }finally{rmSync(f.folder,{recursive:true,force:true});}
  }
});

test("shared rule semantic source is independently hashed even when gitdiff skips its mutation",()=>{
  for(const role of["driver","base","head"]){
    const f=sourceFixture(role),file="crates/vize_patina/src/markup/rule.rs";
    try{
      sourceCustody(f.run,f.root,f.sha,`${role}-valid`,false,f.tree,role);
      f.git("update-index","--assume-unchanged",file);writeFileSync(path.join(f.root,file),"changed all11 traversal semantics\n");
      assert.equal(f.git("diff","HEAD","--name-only"),"");
      assert.throws(()=>sourceCustody(f.run,f.root,f.sha,`${role}-mutated`,false,f.tree,role));
    }finally{rmSync(f.folder,{recursive:true,force:true});}
  }
});


test("all declared tool version receipts use unique labels accepted by the actual executor",()=>{
  assert.deepEqual(VERSION_COMMANDS.map(([,executable])=>executable),["gcc","g++","objdump","nm","readelf","/usr/bin/time"]);
  const directory=realpathSync(mkdtempSync(path.join(tmpdir(),"constructor-version-labels-")));
  try {
    const manifest={command_count:0};const run=executor(directory,manifest,()=>{});
    for(const [label] of VERSION_COMMANDS)run(label,process.execPath,["--version"],directory,process.env);
    assert.equal(manifest.command_count,VERSION_COMMANDS.length);
    assert.throws(()=>run("version-g++",process.execPath,["--version"],directory,process.env));
  }finally{rmSync(directory,{recursive:true,force:true});}
});
