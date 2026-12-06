import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const cwd=process.cwd(),out=path.join(process.env.RUNNER_TEMP,'lsp-cpu-clock');
fs.mkdirSync(out,{recursive:true});
const {foldPerfData,writeGzip,flamegraph,perfMaps}=await import(pathToFileURL(path.join(cwd,'tools/benchmarks/scripts/typecheck-profile-perf.ts')).href);
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const capture=(cmd,args)=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout:60_000,maxBuffer:32*1024*1024});assert.ifError(r.error);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const source=capture('git',['rev-parse','HEAD']);
assert.equal(source,'6d360b2f024d3a22d153973e9bbb3e13970d99d6');
const perf=process.env.PERF_BIN;assert(perf&&fs.existsSync(perf));
const callGraph='dwarf,65528';
const server=fs.realpathSync('target/ci-opt/vize');
const identity={source,workflowHead:process.env.GITHUB_SHA,node:process.version,recipe:{profile:'ci-opt',instrumentation:'no Rust profiling feature; frame pointers and line tables enabled; unstripped',rustflags:process.env.RUSTFLAGS,event:'cpu-clock',frequency:99,callGraph,cpus:'0-7'},binary:{path:server,sha256:hash(server),bytes:fs.statSync(server).size},facts:{rustc:capture('rustc',['-Vv']),cargo:capture('cargo',['-Vv']),kernel:capture('uname',['-a']),libc:capture('getconf',['GNU_LIBC_VERSION']),pageBytes:capture('getconf',['PAGESIZE']),clockTicks:capture('getconf',['CLK_TCK']),cpu:capture('lscpu',['--json']),perf:capture(perf,['--version'])},controls:[],scope:['Diagnostic CPU attribution, not shipping performance or before/after speedup','Includes outer Node observer; its samples are labelled observer (node)','60 seconds without input does not establish quiescent idle','All observed functions retained, not exhaustive Rust source function coverage','No PMU cycle/instruction/cache counter claims']};
const save=()=>fs.writeFileSync(path.join(out,'identity.json'),JSON.stringify(identity,null,2)+'\n');save();
assert(identity.facts.rustc.startsWith('rustc 1.100.0 '));
fs.copyFileSync(server,path.join(out,'vize-symbols'));
const sections=capture('readelf',['-SW',server]);
assert(sections.includes('.symtab')&&sections.includes('.debug_line'));
fs.writeFileSync(path.join(out,'elf-sections.txt'),sections);
fs.writeFileSync(path.join(out,'elf-notes.txt'),capture('readelf',['-n',server]));
fs.writeFileSync(path.join(out,'kernel-kallsyms.txt'),fs.readFileSync('/proc/kallsyms'));
identity.kernelSymbols={sha256:hash(path.join(out,'kernel-kallsyms.txt')),scope:'Original recording host; preserve ephemeral kernel addresses for offline symbolization'};
identity.recordBuildIdPostprocessing='disabled with --no-buildid and --no-buildid-cache; complete image hashes and ELF notes are retained independently';
identity.recordings=[];save();
const artifacts=fs.readFileSync(path.join(out,'build.jsonl'),'utf8').split('\n').filter(l=>l.startsWith('{')).map(l=>JSON.parse(l));
const own=artifacts.filter(a=>a.reason==='compiler-artifact'&&a.executable&&a.target.name==='vize');assert.equal(own.length,1);assert(!own[0].features.includes('profiling'));identity.cargoArtifact=own[0];save();

// Only public run identity and runtime paths reach any process whose user stack
// is recorded. Tokens, credential URLs and arbitrary inherited env are excluded.
const keep=['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TMPDIR','RUNNER_TEMP','GITHUB_RUN_ID','GITHUB_REPOSITORY','GITHUB_SHA','CORSA_PATH','VIZE_VUE_PACKAGE','VIZE_VUE_NAMESPACE_PACKAGE','VIZE_VUE_RUNTIME_DOM_PACKAGE','VIZE_RUNTIME_NODE_MODULES'];
const env={CI:'1',NO_COLOR:'1'};
for(const name of keep)if(process.env[name]!==undefined)env[name]=process.env[name];
env.NODE_OPTIONS='--perf-basic-prof-only-functions --interpreted-frames-native-stack';
const probe=spawnSync(process.execPath,['-e','process.exit(0)'],{env,encoding:'utf8'});assert.equal(probe.status,0,probe.stderr);
identity.recordedChildEnvironmentNames=Object.keys(env).sort();save();
const initialMaps=perfMaps();
function run(label,command,args){
  const data=path.join(out,label+'.data');
  const started=performance.now(),startedUtc=new Date().toISOString();
  // perf's default build-id post-pass resolves callchains and can repeatedly
  // invoke addr2line on Rust DWARF. Sampling needs neither that pass nor its
  // shared cache; actual images are hashed above and decoded with --no-inline.
  const result=spawnSync(perf,['record','--no-buildid','--no-buildid-cache','-e','cpu-clock','-F','99','--call-graph',callGraph,'--inherit','-o',data,'--','taskset','-c',label==='lsp'?'0-7':'0',command,...args],{cwd,env,encoding:'utf8',timeout:600_000,maxBuffer:32*1024*1024});
  fs.writeFileSync(path.join(out,label+'.stdout'),result.stdout??'');fs.writeFileSync(path.join(out,label+'.stderr'),result.stderr??'');
  identity.recordings.push({label,startedUtc,finishedUtc:new Date().toISOString(),elapsedMs:performance.now()-started,status:result.status,signal:result.signal,error:result.error?.message});save();
  for(const name of perfMaps())if(!initialMaps.has(name)&&fs.existsSync(path.join('/tmp',name)))fs.copyFileSync(path.join('/tmp',name),path.join(out,name+'.txt'));
  assert.ifError(result.error);assert.equal(result.status,0,`${label}: ${result.stderr}`);return data;
}
function rename(profile){
  const label=s=>s==='vize check (node)'?'observer (node)':s;
  for(const key of ['roles','roleDsos','phases','quality'])profile[key]=Object.fromEntries(Object.entries(profile[key]).map(([k,v])=>[label(k),v]));
  for(const row of profile.functions)row.role=label(row.role);
  profile.timeline.roles=Object.fromEntries(Object.entries(profile.timeline.roles).map(([k,v])=>[label(k),v]));
  return profile;
}
async function decode(label,data){
  const {folder,stderr}=await foldPerfData(perf,data,'check');
  fs.writeFileSync(path.join(out,label+'-decode.stderr'),stderr);
  const profile=rename(folder.finish(0));
  assert.equal(profile.event.replace(/:$/u,''),'cpu-clock');
  fs.writeFileSync(path.join(out,label+'-profile.json'),JSON.stringify(profile,null,2)+'\n');
  const lines=Array.from(folder.folded(),l=>l.replace(/^vize check \(node\);/u,'observer (node);'));
  await writeGzip(lines,path.join(out,label+'-folded.txt.gz'));
  const header=capture(perf,['report','--stdio','--header-only','-i',data]);fs.writeFileSync(path.join(out,label+'-header.txt'),header);
  // buildid-list forces a sample walk when HEADER_BUILD_ID is absent, so it
  // would reintroduce the post-pass deliberately disabled during recording.
  fs.writeFileSync(path.join(out,label+'-buildids.txt'),'Recording build-id post-pass disabled; complete image SHA256 and ELF notes retained independently.\n');
  return {profile,lines};
}
for(const mode of ['busy','blocked']){
  const control=path.join(out,mode+'.mjs');
  fs.writeFileSync(control,mode==='busy'?'let x=0;const end=performance.now()+2000;while(performance.now()<end)x=Math.imul(x+1,1664525);console.log(x);':'await new Promise(resolve=>setTimeout(resolve,2000));console.log("blocked");');
  const data=run('control-'+mode,process.execPath,[control]);
  const {profile}=await decode('control-'+mode,data);
  identity.controls.push({mode,samples:profile.samples,period:profile.period,event:profile.event});save();
}
const busy=identity.controls.find(x=>x.mode==='busy'),blocked=identity.controls.find(x=>x.mode==='blocked');
assert(busy.samples>=100&&busy.samples<=300,'software CPU event rate did not track 2s busy control');
assert(blocked.samples<=15&&busy.samples>blocked.samples*5,'blocked control did not separate CPU from elapsed time');
identity.softwareCpuEventQualified=true;save();
const resource=path.join(out,'lsp-resource.json');
const data=run('lsp',process.execPath,['tools/support/compat/davinci/lsp-resources.ts','--server',server,'--build','ci-opt, frame pointers, line tables, unstripped; diagnostic CPU attribution','--files','10000','--warm-providers','16','--runs','1','--idle-seconds','60','--out',resource]);
const report=JSON.parse(fs.readFileSync(resource,'utf8'));assert(report.complete&&report.completed_runs===1);assert.equal(report.revision,source);assert.equal(report.server_sha256,identity.binary.sha256);
assert.equal(report.per_run[0].resident_document_witnesses,10000);assert.equal(report.per_run[0].successful_unique_provider_requests,16);assert(report.per_run[0].corsa_gate_cleanup.no_orphans);
const backend=report.per_run[0].dependencies.corsaPath;assert.equal(hash(backend),report.per_run[0].corpus.backendSha256);fs.copyFileSync(backend,path.join(out,'corsa-image'));
identity.backend={path:backend,sha256:hash(backend),version:capture(backend,['--version'])};save();
fs.writeFileSync(path.join(out,'backend-elf-notes.txt'),capture('readelf',['-n',backend]));
for(const name of perfMaps())if(!initialMaps.has(name))fs.copyFileSync(path.join('/tmp',name),path.join(out,name+'.txt'));
const {profile,lines}=await decode('lsp',data);assert(profile.samples>100);
const folded=path.join(out,'lsp-folded.txt');fs.writeFileSync(folded,lines.join('\n')+'\n');
flamegraph(path.join(process.env.RUNNER_TEMP,'flamegraph'),folded,path.join(out,'lsp-cpu.svg'),'Actual 10k-buffer LSP; software CPU-clock, diagnostic build');
identity.complete=true;identity.observedFunctionRows=profile.functions.length;identity.samples=profile.samples;identity.unresolved=profile.unresolved;save();
console.log(JSON.stringify({out,source,samples:profile.samples,observedFunctions:profile.functions.length,softwareCpuEventQualified:true,scope:identity.scope}));
