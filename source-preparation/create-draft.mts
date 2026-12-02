/** Read-only Git/source custody plus writing a NONEXECUTABLE preparation draft. */
import {existsSync,lstatSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,relative,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {admitLinuxIdentity} from './admit-linux-identity.mts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const sources={B:'/tmp/vize-l3-production-perf-baseline-20261203',C:'/tmp/vize-l3-static-production-20261203'};
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const git=(args:readonly string[]):string=>{const result=spawnSync('/usr/bin/git',['-C',sources.C,...args],{encoding:'utf8',maxBuffer:8*1024*1024});if(result.status!==0||result.error||result.signal)throw new Error('read-only Git custody failed');return result.stdout;};
function filesUnder(path:string):string[]{return readdirSync(path,{withFileTypes:true}).flatMap(entry=>entry.name==='.git'?[]:entry.isDirectory()?filesUnder(join(path,entry.name)):entry.isFile()?[join(path,entry.name)]:[]);}
const locks:unknown=JSON.parse(readFileSync(root+'/source-preparation/product-source-receipts/all-locks.json','utf8'));
if(!Array.isArray(locks))throw new Error('five source locks array');const lockPaths=locks.map((item:unknown)=>{if(typeof item!=='object'||item===null||!('path'in item)||typeof item.path!=='string')throw new Error('source lock path');return item.path;});
if(lockPaths.length!==5)throw new Error('source lock census changed');
for(const source of Object.values(sources))for(const path of lockPaths){
 const physical=join(source,path);
 if(!existsSync(physical)||!lstatSync(physical).isFile())throw new Error('mandatory physical source lock unavailable: '+physical);
}
const changed=git(['diff','--name-only','629c8e3d20d6f05a47d3c4cb882a39546f8ba95f','5452bc76eb980a1c5ac56c2b1bd1979f071b3a1e']).trim().split('\n');
const routes=['Cargo.toml','rust-toolchain.toml','crates/vize_maestro/src/source_project/template.rs','crates/vize_incremental/src/template/document/store.rs','crates/vize_atelier_dom/src/compile/inner.rs','crates/vize_atelier_dom/src/compile/stage_options.rs','crates/vize_atelier_dom/src/compile/selection.rs','crates/vize_atelier_sfc/src/compile/entry.rs','tools/benchmarks/scripts/instruction-counts-lib.mjs'];
const harness=filesUnder(sources.C+'/tools/benchmarks/crates/davinci_harness').filter(path=>path.endsWith('.rs')||path.endsWith('/Cargo.toml')).map(path=>relative(sources.C,path));
const selected=[...new Set([...lockPaths,...changed,...routes,...harness])].sort();
const pins:{scope:string;path:string;sha256:string;role:string}[]=[];
for(const [scope,source]of Object.entries(sources))for(const path of selected){const physical=join(source,path);if(!existsSync(physical)||!lstatSync(physical).isFile())continue;const role=lockPaths.includes(path)?'lock':path==='Cargo.toml'?'profile':path==='tools/benchmarks/scripts/instruction-counts-lib.mjs'?'parser':harness.includes(path)?'harness':path.endsWith('Cargo.toml')?'manifest':'source';pins.push({scope,path,sha256:hash(readFileSync(physical)),role});}
const exclude=new Set(['source-preparation/manifest-draft.json','source-preparation/manifest-preparation.json','source-preparation/executable-manifest-draft.json','source-preparation/executable-manifest.json','source-preparation/source-freeze.json','source-preparation/capsule-inventory.json']);
const preparations:string[]=[];const builds:unknown[]=[];
for(const packet of ['D','S','Q'])for(const side of ['B','C'])for(const instrumented of [false,true]){
 const id=`${packet}-${side}-${instrumented?'instruction':'native'}`,variant=side==='B'?'baseline':'candidate';
 const path=`source-preparation/metadata-final-v3/${id}.preparation.json`;preparations.push(path);
 const raw:unknown=JSON.parse(readFileSync(join(root,path),'utf8'));if(typeof raw!=='object'||raw===null||!('features'in raw)||!Array.isArray(raw.features)||!raw.features.every((feature:unknown)=>typeof feature==='string'))throw new Error('closed prepared features');
 builds.push({id,packet,side,instrumented,manifest_path:`Cargo.${variant}.toml`,lock_path:`Cargo.${variant}.lock`,package:'vize_l3_production_profile',target_name:'probe',features:raw.features,artifact_features:null,feature_graph:null,metadata_source:null,target_dir:`/tmp/l3-owner-build/targets/${id}`,expected_source:side==='B'?'629c8e3d20d6f05a47d3c4cb882a39546f8ba95f':'5452bc76eb980a1c5ac56c2b1bd1979f071b3a1e'});
}
// Freeze the exact new index before hashing it; never pin its previous generation.
writeFileSync(join(root,'source-preparation/metadata-index.json'),JSON.stringify({schema:'vize.l3-owner-perf-metadata-inputs.v1',preparations},null,2)+'\n');
for(const physical of filesUnder(root).sort()){const path=relative(root,physical);if(exclude.has(path))continue;const role=path.startsWith('source-preparation/')?'metadata':path.startsWith('tools/')&&path.endsWith('.mts')?'tool':/^Cargo\..*\.lock$/u.test(path)?'lock':path.startsWith('Cargo.')?'manifest':'source';pins.push({scope:'driver',path,sha256:hash(readFileSync(physical)),role});}
const identity=admitLinuxIdentity(root);
const draft={schema:'vize.l3-owner-perf-manifest.v1',baseline:'629c8e3d20d6f05a47d3c4cb882a39546f8ba95f',baseline_tree:'07618fc07ad707e8e5c8e0ed99affc337f124861',candidate:'5452bc76eb980a1c5ac56c2b1bd1979f071b3a1e',candidate_tree:'edc1530bc8cbaff54d98896c76e961eb98984725',patch_sha256:'135f28ec2333ff0ac403a5853361cbadb542ef2d68f4b51d0f4fd70962a81b08',proposal_sha256:'16aba3f7b552f08f518a31556da182ba5bb336c4c81203e819dddcd3c2fee5f4',target:'x86_64-unknown-linux-gnu',toolchain:'1.100.0',files:pins,cells:null,builds,...identity,release_profile:{opt_level:'3',lto:'fat',codegen_units:1,panic:'unwind',debug:false,overflow_checks:false,incremental:false}};
writeFileSync(join(root,'source-preparation/executable-manifest-draft.json'),JSON.stringify(draft)+'\n');
console.log(JSON.stringify({preparation_only:true,pins:pins.length,builds:builds.length,physical_sources:sources,source_refs:git(['rev-parse','HEAD','HEAD^{tree}']).trim().split('\n')}));
