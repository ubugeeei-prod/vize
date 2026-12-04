import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { preflight } from "./preflight.mjs";
import { executor } from "./custody.mjs";
import { SOURCE_BASE } from "./contract.mjs";
const reviewed=JSON.parse(readFileSync(new URL("reviewed-head.json",import.meta.url),"utf8"));
const env={GITHUB_EVENT_NAME:"workflow_dispatch",CALLBACK_CONSTRUCTOR_PROFILE:"true",MARKUP_REUSE_PROFILE:"false",BASE_SHA:SOURCE_BASE,HEAD_SHA:reviewed.sha,DRIVER_SHA:"1".repeat(40),RUSTUP_TOOLCHAIN:"1.100.0",CARGO_INCREMENTAL:"0",CARGO_BUILD_JOBS:"8"};

test("owning dispatch preflight binds literal source/ref/schema/profile before any build",()=>{
  preflight(env,reviewed);
  for(const change of[{GITHUB_EVENT_NAME:"push"},{CALLBACK_CONSTRUCTOR_PROFILE:"false"},{MARKUP_REUSE_PROFILE:"true"},{BASE_SHA:reviewed.sha},{HEAD_SHA:SOURCE_BASE},{DRIVER_SHA:"branch-name"},{RUSTUP_TOOLCHAIN:"stable"},{CARGO_INCREMENTAL:"1"},{CARGO_BUILD_JOBS:"16"},{RUSTFLAGS:"-Copt-level=2"},{CARGO_PROFILE_CI_OPT_LTO:"off"},{CARGO_TARGET_I686_UNKNOWN_LINUX_GNU_LINKER:"other"}])assert.throws(()=>preflight({...env,...change},reviewed));
  assert.throws(()=>preflight(env,{sha:null,tree:null}));
});

test("raw command files and native exit2/failure/signal remain first-class evidence",()=>{
  const folder=mkdtempSync(path.join(tmpdir(),"constructor-driver-controls-"));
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
    assert.match(text,/bootstrap\.mjs/u);assert.match(text,/driver\.test\.mjs/u);assert.match(text,/callback-constructor-evidence\//u);
    assert.match(text,/always\(\)/u);assert.match(text,/retention-days/u);
  }
  const job=generated.slice(generated.indexOf("\n  callback-constructor:"));
  assert.match(job,/runs-on: blacksmith-16vcpu-ubuntu-2404/u);assert.doesNotMatch(job,/setup-wild|CARGO_PROFILE|actions\/cache/u);
  assert(job.indexOf("bootstrap.mjs")<job.indexOf("path: head"));
});
