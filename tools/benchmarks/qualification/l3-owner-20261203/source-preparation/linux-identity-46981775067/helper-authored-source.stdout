/** Bounded Ubuntu tool-identity stage only. Never builds or runs product code. */
import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isAbsolute,join,resolve,delimiter} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const SHA='0ef1bc386059596dada8fb65b50425aab2ea637a';
const SOURCE_CAPSULE=Object.freeze({head:'2efffe37daf8222b2dcf5defbebb8466a6661091',tree:'cf5b9014a1a5d8371b920ba68a386a63aa39ce0d',helper_sha256:'227914a5238ad301c3acde1ab721b439dbae91c92557e7024bcbca42f8f9828a',workflow_sha256:'6b6308c633df21713722ad3764355566c33d125f2edcdde6a0e33c3cd2572bbe'});
export const TOTAL_HELPER_BUDGET_MS=720000;
const digest=(bytes:Uint8Array):string=>createHash('sha256').update(bytes).digest('hex');
function need(value:unknown,message:string):asserts value {if(!value)throw new Error(message);}
export function boundedChildTimeout(requested:number,remaining:number):number {
 need(Number.isSafeInteger(requested)&&requested>0&&requested<=600000,'invalid existing child timeout');
 need(Number.isSafeInteger(remaining)&&remaining>0&&remaining<=TOTAL_HELPER_BUDGET_MS,'total helper budget exhausted');
 return Math.min(requested,remaining);
}
export function validateVersions(rustc:string,cargo:string):void {
 const lines=rustc.trimEnd().split('\n');
 need(lines[0]?.startsWith('rustc 1.100.0 (0ef1bc386 '),'exact rustc release/short commit');
 need(lines.includes('release: 1.100.0')&&lines.includes('commit-hash: '+SHA)&&lines.includes('host: x86_64-unknown-linux-gnu'),'exact Linux rustc release/commit/host');
 need(/^cargo 1\.100\.0 \(3acc79c0c 2026-11-05\)\n$/u.test(cargo),'exact qualified Cargo version');
}
function executable(name:string):string {
 for(const part of (process.env.PATH??'').split(delimiter)) {if(!isAbsolute(part))continue;const candidate=join(part,name);if(existsSync(candidate))return realpathSync(candidate);}
 throw new Error('required owning executable unavailable: '+name);
}
export function main(args:readonly string[]):void {
 const started=process.hrtime.bigint(),deadline=started+BigInt(TOTAL_HELPER_BUDGET_MS)*1000000n;
 need(process.platform==='linux'&&process.arch==='x64','Ubuntu Linux x64 required');
 need(process.version==='v24.14.0','owning package Node24.14.0 required');
 need(args.length===2&&args[0]==='--output'&&typeof args[1]==='string'&&isAbsolute(args[1]),'one absolute output required');
 const output=args[1];need(!existsSync(output),'refuse reused identity evidence directory');mkdirSync(output);
 const sha=process.env.GITHUB_SHA;need(typeof sha==='string'&&/^[a-f0-9]{40}$/u.test(sha),'actual workflow Git SHA required');
 const helper=readFileSync(fileURLToPath(import.meta.url));
 writeFileSync(join(output,'scope.json'),JSON.stringify({schema:'vize.l3-owner-tool-identity-scope.v1',scope:'source-only-linux-rust-cargo-identity',product_builds:0,product_requests:0,measurements:0,performance_authorized:false,source_capsule:SOURCE_CAPSULE,workflow_head:sha,helper_sha256:digest(helper),total_helper_budget_ms:TOTAL_HELPER_BUDGET_MS,started_ns:started.toString(),deadline_ns:deadline.toString(),run_id:process.env.GITHUB_RUN_ID??null,run_attempt:process.env.GITHUB_RUN_ATTEMPT??null,node_version:process.version,node_executable:realpathSync(process.execPath),node_sha256:digest(readFileSync(process.execPath))},null,2)+'\n',{flag:'wx'});
 for(const name of ['RUSTUP_DIST_SERVER','RUSTUP_UPDATE_ROOT','RUSTUP_TOOLCHAIN','RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','RUSTC_WRAPPER','RUSTC_WORKSPACE_WRAPPER'])need(process.env[name]===undefined,'unlisted tool override: '+name);
 const run=(id:string,argv:readonly string[],timeout=60000):string=>{
  const remaining=Number((deadline-process.hrtime.bigint())/1000000n);
  let effective:number;
  try{effective=boundedChildTimeout(timeout,remaining);}catch(error:unknown){writeFileSync(join(output,id+'.budget-refusal.json'),JSON.stringify({total_helper_budget_ms:TOTAL_HELPER_BUDGET_MS,remaining_ms:remaining,requested_child_timeout_ms:timeout,error:error instanceof Error?error.message:String(error)})+'\n',{flag:'wx'});throw error;}
  writeFileSync(join(output,id+'.intent.json'),JSON.stringify({argv,cwd:process.cwd(),timeout_ms:effective,requested_child_timeout_ms:timeout,remaining_budget_ms:remaining,max_buffer_bytes:8388608})+'\n',{flag:'wx'});
  const result=spawnSync(argv[0]??'',argv.slice(1),{shell:false,maxBuffer:8388608,timeout:effective,killSignal:'SIGKILL'});
  const stdout=result.stdout??Buffer.alloc(0),stderr=result.stderr??Buffer.alloc(0);
  writeFileSync(join(output,id+'.stdout'),stdout,{flag:'wx'});writeFileSync(join(output,id+'.stderr'),stderr,{flag:'wx'});
  writeFileSync(join(output,id+'.completion.json'),JSON.stringify({status:result.status,signal:result.signal,error:result.error?String(result.error):null,stdout_bytes:stdout.byteLength,stderr_bytes:stderr.byteLength,stdout_sha256:digest(stdout),stderr_sha256:digest(stderr)})+'\n',{flag:'wx'});
  need(result.status===0&&!result.signal&&!result.error,'retained first tool-identity failure: '+id);
  need(stdout.byteLength<=1048576,'identity stdout cap');const text=stdout.toString('utf8');need(Buffer.from(text).equals(stdout),'lossless identity UTF8');return text;
 };
 need(run('checkout',['/usr/bin/git','rev-parse','HEAD'])===sha+'\n','physical workflow source mismatch');
 need(digest(Buffer.from(run('helper-authored-source',['/usr/bin/git','show',sha+':source-preparation/host-identity.mts'])))===digest(helper),'physical helper differs from actual workflow Git blob');
 const rustup=executable('rustup');run('rustup-version',[rustup,'--version']);
 run('install',[rustup,'toolchain','install','1.100.0','--profile','minimal','--no-self-update'],600000);
 const toolPath=(name:string):string=>{const text=run('which-'+name,[rustup,'which','--toolchain','1.100.0',name]);need(text.endsWith('\n')&&text.trim().split('\n').length===1,'exact owning tool path');return realpathSync(text.trim());};
 const rustc=toolPath('rustc'),cargo=toolPath('cargo'),rustcVv=run('rustc-vv',[rustc,'--version','--verbose']),cargoVersion=run('cargo-version',[cargo,'--version']);validateVersions(rustcVv,cargoVersion);
 const binary=(path:string)=>{const bytes=readFileSync(path);need(bytes.length>64&&bytes.subarray(0,5).equals(Buffer.from([127,69,76,70,2]))&&bytes[5]===1&&bytes[18]===62&&bytes[19]===0,'actual Linux ELF64 x86_64 tool');return {path,bytes:bytes.byteLength,sha256:digest(bytes)};};
 const rustcIdentity=binary(rustc),cargoIdentity=binary(cargo),elapsed=Number((process.hrtime.bigint()-started)/1000000n);
 need(elapsed<TOTAL_HELPER_BUDGET_MS,'total helper budget exhausted before identity publication');
 writeFileSync(join(output,'identity.json'),JSON.stringify({schema:'vize.l3-owner-linux-tool-identity.v1',scope:'source-only-no-product-build-or-measurement',source_capsule:SOURCE_CAPSULE,workflow_head:sha,total_helper_budget_ms:TOTAL_HELPER_BUDGET_MS,elapsed_ms:elapsed,rustc:rustcIdentity,cargo:cargoIdentity,rustc_vv:rustcVv,cargo_version:cargoVersion,node_version:process.version,node_sha256:digest(readFileSync(process.execPath)),runtime_authorized:false},null,2)+'\n',{flag:'wx'});
}
const entry=process.argv[1];if(entry!==undefined&&import.meta.url===pathToFileURL(resolve(entry)).href){try{main(process.argv.slice(2));}catch(error:unknown){process.stderr.write((error instanceof Error?error.stack??error.message:String(error))+'\n');process.exitCode=1;}}
