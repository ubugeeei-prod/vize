import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SOURCE_BASE, EXAMPLE, TARGETS, ARCHES, MODES, ROLES, OPERATIONS, PAIRS, MEMORY_PAIRS, ARTIFACTS, catalog, corrected, validateBuild, validateBindings, validateCatalogs, validateCapture, validateCaptures, validateObservation, validateMemory, assertCompletePairs, assertCompleteAllocations } from "./contract.mjs";
import { preflight } from "./preflight.mjs";
import { executor, sourceCustody, fileBytes, variantCustody, artifactBytes, assertNoAmbientCargoConfig, save, hash, OVERLAYS, overlayDestination, overlaySource, VERSION_COMMANDS } from "./custody.mjs";
import { retainCodegen } from "./codegen.mjs";
import { report } from "./report.mjs";
import { prepareSmallvecArchive, smallvecSourceCustody,guardArchive } from "./smallvec.mjs";
import { guardJournal } from "./journal.mjs";
import { census } from "./files.mjs";
import { buildWithRetention, guardProducer } from "./producer.mjs";

const owner = path.dirname(fileURLToPath(import.meta.url));
const workspace = realpathSync(process.env.GITHUB_WORKSPACE);
const driver = realpathSync(path.join(workspace,"driver"));
const evidence = realpathSync(path.join(workspace,"callback-constructor-evidence"));
const campaignRoot = path.join(realpathSync(process.env.RUNNER_TEMP),`callback-constructor-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`);
const reviewed = JSON.parse(readFileSync(path.join(owner,"reviewed-head.json"),"utf8"));
const manifest = { schema:1,purpose:"Supplementary exactE162-to-0ebf current-main native64+i686 constructor/callback observations, separate original70 HOLD",started_at:new Date().toISOString(),command_count:0,command_log:"commands.jsonl",sources:{},build_attempts:[],variants:[],catalogs:[],captures:[],samples:[],allocations:[],memory:[],custody:[],failure:null };
const persist = () => save(path.join(evidence,"manifest.json"),manifest);
const run = executor(evidence,manifest,persist);
const captures = new Map(); const retained = new Map(); const dependencies = new Map(); const installed = new Set();const capturedSmallvecRoles=new Set();
let phase = 0;
let childEnv;
let finished = false;
function guard(name) {
  const prefix=`guard-${phase++}-${name}`, failures=[];
  for(const role of ["driver",...ROLES]) {
    if(!manifest.sources[role]) continue;
    const source=manifest.sources[role];
    try { const current=sourceCustody(run,source.root,source.sha,`${prefix}-${role}`,installed.has(role),source.tree,role); assert.equal(current.owner_role,source.owner_role); assert.deepEqual(current.owning_files,source.owning_files); assert.deepEqual(current.absent_owners,source.absent_owners); assert.deepEqual(current.physical,source.physical);assert.deepEqual(current.all_rust_cargo,source.all_rust_cargo); manifest.custody.push({phase:name,role,ok:true}); }
    catch(error) { manifest.custody.push({phase:name,role,ok:false,error:String(error)}); failures.push(error); }
  }
  for(const variant of manifest.variants) {
    try { manifest.custody.push({phase:name,variant_id:variant.id,ok:true,...variantCustody(variant,retained.get(variant.id))}); }
    catch(error) { manifest.custody.push({phase:name,variant_id:variant.id,ok:false,error:String(error)}); failures.push(error); }
    try { const current = smallvecSourceCustody(variant,evidence,false); assert.deepEqual(current,dependencies.get(variant.id)); manifest.custody.push({phase:name,variant_id:variant.id,smallvec_ok:true}); }
    catch(error) { manifest.custody.push({phase:name,variant_id:variant.id,smallvec_ok:false,error:String(error)}); failures.push(error); }
  }
  for(const attempt of manifest.build_attempts) {
    try {guardProducer(attempt,evidence);manifest.custody.push({phase:name,producer_id:attempt.id,retention_ok:true});}
    catch(error){manifest.custody.push({phase:name,producer_id:attempt.id,retention_ok:false,error:String(error)});failures.push(error);}
  }
  if(manifest.smallvec_archive){try{guardArchive(manifest.smallvec_archive);}catch(error){manifest.custody.push({phase:name,locked_archive_ok:false,error:String(error)});failures.push(error);}}
  if(childEnv)for(const role of ROLES) {
    try {assertNoAmbientCargoConfig(manifest.sources[role].root,childEnv.CARGO_HOME);}
    catch(error){manifest.custody.push({phase:name,role,ambient_config_failure:String(error)});failures.push(error);}
  }
  if(name==="finally"){try{manifest.raw_stream_guard=guardJournal(evidence,manifest.command_count);}catch(error){failures.push(error);manifest.raw_stream_guard_failure=String(error);}}
  persist(); assert.equal(failures.length,0,`source/overlay/ELF custody failed at ${name}`);
}
function observe(label,variant,args,expected=[0]) { return run(label,variant.executable,args,manifest.sources[variant.role].root,childEnv,120000,expected); }
function captureFor(variant,plan) { const value=captures.get(`${variant.id}/${plan.case.id}`); assert(value); return value; }
function envelope(variant,raw) { return {variant_id:variant.id,source_sha:variant.sha,raw}; }
function witnessDirectory(variant,plan) { return path.join(evidence,"captures",variant.id,plan.case.id); }
function checkCaptures() {
  // Full packet buffers are loaded one capture at a time. After complete
  // validation only small immutable witness/hash handles remain in this map.
  const lazy = manifest.captures.map(row=>({variant_id:row.variant_id,source_sha:row.source_sha,case_id:row.case_id,raw:row.raw,get artifacts(){return artifactBytes(row.directory,ARTIFACTS);}}));
  const validated=validateCaptures(lazy,manifest.variants);
  for(const [key,value]of validated)captures.set(key,value);
}
try {
  persist(); preflight(process.env,reviewed);
  assert.equal(process.platform,"linux"); assert.equal(process.arch,"x64"); assert.equal(realpathSync(owner),path.join(driver,"tools/benchmarks/observers/callback_constructor"));
  assert(!existsSync(campaignRoot),"one fresh campaign target root required"); mkdirSync(campaignRoot);
  manifest.environment={platform:process.platform,architecture:process.arch,rustup_toolchain:process.env.RUSTUP_TOOLCHAIN,cargo_build_jobs:process.env.CARGO_BUILD_JOBS,cargo_incremental:process.env.CARGO_INCREMENTAL,rayon_num_threads:"1",profile:"ci-opt unchanged: opt3/thin LTO/16 codegen units",targets:TARGETS,targets_independent:true};
  manifest.sources.driver=sourceCustody(run,driver,process.env.DRIVER_SHA,"before-driver",false,undefined,"driver");
  for(const [role,sha]of[["base",SOURCE_BASE],["head",reviewed.sha]]) {
    const root=realpathSync(path.join(workspace,role));
    manifest.sources[role]=sourceCustody(run,root,sha,`before-${role}`,false,role==="head"?reviewed.tree:undefined,role);
  }
  run("source-ancestry","git",["-C",manifest.sources.head.root,"merge-base","--is-ancestor",SOURCE_BASE,reviewed.sha],driver,process.env);
  const cargoHome=path.join(campaignRoot,"cargo-home"); mkdirSync(cargoHome);
  childEnv={...process.env,CARGO_HOME:cargoHome,RAYON_NUM_THREADS:"1",LC_ALL:"C",LANG:"C"};
  manifest.environment.cargo_home={path:cargoHome,initially_empty:true,config_override:"none; isolated home and checked ancestor configurations"};
  for(const role of ROLES)assertNoAmbientCargoConfig(manifest.sources[role].root,cargoHome);
  for(const [label,executable,args]of[["rustc-version","rustc",["-vV"]],["cargo-version","cargo",["-vV"]],["rust-targets","rustup",["target","list","--installed"]],["cpu","lscpu",[]],["kernel","uname",["-a"]]]) {
    const result=run(label,executable,args,driver,childEnv);
    if(label==="rustc-version")assert.match(result.stdout,/^release: 1\.100\.0$/mu);
    if(label==="rust-targets")for(const {triple}of Object.values(TARGETS))assert(result.stdout.split("\n").includes(triple));
  }
  run("apt-update","sudo",["apt-get","update"],driver,childEnv,600000);
  run("apt-multilib","sudo",["apt-get","install","-y","gcc-multilib","g++-multilib","pkg-config","binutils","time"],driver,childEnv,600000);
  run("package-versions","dpkg-query",["-W","gcc-multilib","g++-multilib","libc6-dev-i386","binutils","time"],driver,childEnv);
  for(const [label,executable]of VERSION_COMMANDS)run(label,executable,["--version"],driver,childEnv);
  manifest.smallvec_archive=prepareSmallvecArchive(run,manifest.sources,evidence,childEnv,manifest);persist();
  const overlay=Object.fromEntries(OVERLAYS.map(name=>[name,fileBytes(overlaySource(owner,name))]));
  for(const role of ROLES) {
    for(const name of OVERLAYS) {
      const destination=path.join(manifest.sources[role].root,overlayDestination(name)); assert(!existsSync(destination)); mkdirSync(path.dirname(destination),{recursive:true}); copyFileSync(overlaySource(owner,name),destination);
    }
    installed.add(role);
  }
  guard("after-overlay");
  for(const role of ROLES)for(const arch of ARCHES)for(const mode of MODES) {
    const id=`${role}-${arch}-${mode}`,source=manifest.sources[role],target=path.join(campaignRoot,id); assert(!existsSync(target));
    const args=["rustc","--locked","--profile","ci-opt","--target",TARGETS[arch].triple,"-p","vize_patina","--example",EXAMPLE,"--message-format=json","--verbose","--color","never","--","--check-cfg","cfg(callback_constructor_instrumented)",...(mode==="instrumented"?["--cfg","callback_constructor_instrumented"]:[])];
    const attempt={id,role,arch,mode,source_sha:source.sha,target_root:target,args,status:"started"};manifest.build_attempts.push(attempt);persist();
    const {built,producer}=buildWithRetention({run,attempt,cwd:source.root,env:{...childEnv,CARGO_TARGET_DIR:target},timeout:90*60*1000,evidence,persist});
    const records=built.stdout.trim().split(/\r?\n/u).filter(Boolean).map(line=>JSON.parse(line));
    const artifact=records.find(row=>row.reason==="compiler-artifact"&&row.target?.name===EXAMPLE&&row.executable); assert(artifact);
    assert.equal(artifact.executable,producer.original.file,"Cargo must identify its already retained exact fresh-target producer");
    const rustcs=built.stderr.split(/\r?\n/u).filter(line=>line.includes(`--crate-name ${EXAMPLE} `)&&line.includes("rustc"));
    assert(path.normalize(artifact.executable)===artifact.executable&&artifact.executable.startsWith(`${target}/${TARGETS[arch].triple}/ci-opt/`),"unverified artifact must remain inside its fresh owning target");
    const bytes=fileBytes(artifact.executable);
    const destination=producer.retained.file;
    save(path.join(evidence,`unverified-build-${id}.json`),{attempt,artifact,rustc_candidates:rustcs,elf_sha256:hash(bytes),retained:destination,qualification:"unvalidated; no execution/measurement credit"});
    assert.equal(rustcs.length,1);
    const binding={id,role,arch,mode,sha:source.sha,tree:source.tree,source_root:source.root,target_root:target,executable:artifact.executable,elf_sha256:hash(bytes)};
    const variant=validateBuild(binding,records,rustcs[0],bytes,reviewed,overlay);
    const dependency=smallvecSourceCustody(variant,evidence,!capturedSmallvecRoles.has(role));capturedSmallvecRoles.add(role);dependencies.set(id,dependency);
    save(path.join(evidence,`smallvec-receipt-${id}.json`),{variant_id:id,source_sha:source.sha,cargo:variant.smallvec,physical:dependency,authority:"independently locked transport; complete11 actual registry bodies and every present optional metadata file; no historical backfill"});
    chmodSync(variant.executable,0o555);attempt.status="validated";persist();
    retained.set(id,destination); manifest.variants.push(variant);
    save(path.join(evidence,`build-receipt-${id}.json`),{binding,artifact,rustc:rustcs[0],retained:destination,identity:variantCustody(variant,destination)});
    retainCodegen(run,variant,destination,evidence,childEnv,driver);guard(`built-${id}`);
  }
  validateBindings(manifest.variants); guard("before-captures");
  for(const variant of manifest.variants)manifest.catalogs.push(envelope(variant,observe(`list-${variant.id}`,variant,["list"])));
  validateCatalogs(manifest.catalogs,manifest.variants);
  for(const variant of manifest.variants)for(const plan of catalog()) {
    const directory=witnessDirectory(variant,plan);mkdirSync(directory,{recursive:true});
    const status=variant.role==="base"&&corrected(plan)?2:0;
    const raw=observe(`capture-${variant.id}-${plan.case.id}`,variant,["capture",plan.case.id,directory],[status]);
    const validation=validateCapture(raw,artifactBytes(directory,ARTIFACTS),variant,plan);captures.set(`${variant.id}/${plan.case.id}`,validation);
    manifest.captures.push({variant_id:variant.id,source_sha:variant.sha,case_id:plan.case.id,raw,directory,validation});persist();
  }
  checkCaptures();guard("before-timing");
  for(const arch of ARCHES)for(const operation of OPERATIONS)for(const plan of catalog()) {
    for(let pair=0;pair<PAIRS;pair++) {
      const first=pair%2?"head":"base",row={arch,operation,case_id:plan.case.id,pair,first,base:null,head:null};
      for(const role of[first,first==="base"?"head":"base"]) {
        const variant=manifest.variants.find(v=>v.id===`${role}-${arch}-normal`);
        const raw=observe(`timing-${arch}-${operation}-${plan.case.id}-${pair}-${role}`,variant,["observe",plan.case.id,operation,witnessDirectory(variant,plan)]);
        validateObservation(raw,variant,plan,captureFor(variant,plan),operation);row[role]=envelope(variant,raw);
      }
      manifest.samples.push(row);
    }
    persist();
  }
  assertCompletePairs(manifest.samples,manifest.variants,captures);guard("before-allocation");
  for(const arch of ARCHES)for(const operation of OPERATIONS)for(const plan of catalog())for(const role of ROLES) {
    const variant=manifest.variants.find(v=>v.id===`${role}-${arch}-instrumented`);
    const raw=observe(`allocation-${arch}-${operation}-${plan.case.id}-${role}`,variant,["observe",plan.case.id,operation,witnessDirectory(variant,plan)]);
    validateObservation(raw,variant,plan,captureFor(variant,plan),operation);
    manifest.allocations.push({arch,operation,case_id:plan.case.id,role,observation:envelope(variant,raw)});persist();
  }
  assertCompleteAllocations(manifest.allocations,manifest.variants,captures);guard("before-rss");
  for(const arch of ARCHES)for(const operation of OPERATIONS)for(const plan of catalog())for(let pair=0;pair<MEMORY_PAIRS;pair++) {
    const first=pair%2?"head":"base",row={arch,operation,case_id:plan.case.id,pair,first,base:null,head:null};
    for(const role of[first,first==="base"?"head":"base"]) {
      const variant=manifest.variants.find(v=>v.id===`${role}-${arch}-normal`);
      const label=`rss-${arch}-${operation}-${plan.case.id}-${pair}-${role}`,timefile=path.join(evidence,`${label}.time`);
      const raw=run(label,"/usr/bin/time",["-v","-o",timefile,variant.executable,"memory",plan.case.id,operation,witnessDirectory(variant,plan)],manifest.sources[role].root,childEnv);
      const time_text=readFileSync(timefile,"utf8");validateMemory(raw,time_text,variant,plan,captureFor(variant,plan),operation);row[role]={...envelope(variant,raw),time_text};
    }
    manifest.memory.push(row);persist();
  }
  assertCompletePairs(manifest.memory,manifest.variants,captures,"memory");checkCaptures();guard("after-observations");
  finished = true;persist();
} catch(error) {
  manifest.failure={message:String(error),stack:error.stack,at:new Date().toISOString()};persist();process.exitCode=1;
} finally {
  try {guard("finally");}catch(error){manifest.final_custody_failure=String(error);process.exitCode=1;}
  if(finished&&!manifest.failure&&!manifest.final_custody_failure) {
    try {report(manifest,evidence);manifest.completed_at=new Date().toISOString();}
    catch(error){manifest.failure={message:String(error),stack:error.stack,at:new Date().toISOString()};process.exitCode=1;}
  }
  manifest.ended_at=new Date().toISOString();persist();
  if(manifest.failure||manifest.final_custody_failure)writeFileSync(path.join(evidence,"failure.txt"),JSON.stringify({failure:manifest.failure,final_custody_failure:manifest.final_custody_failure},null,2)+"\n");
  try{save(path.join(evidence,"physical-file-census.json"),census(evidence).filter(row=>row.file!=="physical-file-census.json"));}catch(error){manifest.census_failure=String(error);manifest.failure??={message:String(error),at:new Date().toISOString(),phase:"physical-file-census"};delete manifest.completed_at;manifest.report_refused_due_to_census=true;process.exitCode=1;persist();writeFileSync(path.join(evidence,"failure.txt"),JSON.stringify({failure:manifest.failure,census_failure:manifest.census_failure},null,2)+"\n");}
}
