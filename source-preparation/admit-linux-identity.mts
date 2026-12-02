/** Source-authenticated Linux identity only; this never authorizes a build or measurement. */
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {array,equal,fields,hash,integer,parse,record,requireThat,sha256,string} from '../tools/guards.mts';
export const IDENTITY_RUN=46981775067;
export const IDENTITY_HEAD='b285b7b2ca905f2614946355d4ca9e9747479bf8';
export const IDENTITY_ARCHIVE_SHA256='bcf4d031ca4afa4beb97b6ac72a4d550fa0f4d44a7c12fe37b3f17ed59e17364';
const HELPER_SHA256='126b2c42bcd78f7cf6523004fa3e6fd85568200f241bca796b5f27c0fec9991b';
const ZIP_FILE_INVENTORY_SHA256='6f7acf0db45d8c0a8b1c24375d76476d2ec2c541c8860254a1eb9f78763d06aa';
const EXPECTED_CAPSULE={head:'2efffe37daf8222b2dcf5defbebb8466a6661091',tree:'cf5b9014a1a5d8371b920ba68a386a63aa39ce0d',helper_sha256:'227914a5238ad301c3acde1ab721b439dbae91c92557e7024bcbca42f8f9828a',workflow_sha256:'6b6308c633df21713722ad3764355566c33d125f2edcdde6a0e33c3cd2572bbe'};
export interface LinuxToolIdentity {rustc_sha256:string;cargo_sha256:string;rustc_vv:string;cargo_version:string}
export function admitLinuxIdentity(root:string):LinuxToolIdentity {
 const directory=join(root,'source-preparation','linux-identity-46981775067');
 const read=(path:string)=>readFileSync(join(directory,path));
 const inventory=readFileSync(join(root,'source-preparation','linux-identity-46981775067-files.json'));
 equal(sha256(inventory),ZIP_FILE_INVENTORY_SHA256,'immutable inventory derived from authenticated ZIP');
 const rawFiles=array(parse(inventory.toString('utf8')));equal(rawFiles.length,34,'all actual ZIP members');
 for(const value of rawFiles){const file=record(value);fields(file,['path','bytes','sha256'],'actual ZIP member');const path=string(file.path);requireThat(!path.includes('/')&&!path.includes('\\')&&path!=='.'&&path!=='..','bounded raw member');const bytes=read(path);equal([bytes.length,sha256(bytes)],[integer(file.bytes),hash(file.sha256)],'extracted bytes belong to authenticated ZIP inventory');}
 const json=(path:string)=>record(parse(read(path).toString('utf8')));
 const identity=json('identity.json'),scope=json('scope.json');
 fields(identity,['schema','scope','source_capsule','workflow_head','total_helper_budget_ms','elapsed_ms','rustc','cargo','rustc_vv','cargo_version','node_version','node_sha256','runtime_authorized'],'actual identity');
 equal([identity.schema,identity.scope,identity.workflow_head,identity.runtime_authorized],['vize.l3-owner-linux-tool-identity.v1','source-only-no-product-build-or-measurement',IDENTITY_HEAD,false],'actual identity scope');
 equal([scope.product_builds,scope.product_requests,scope.measurements,scope.performance_authorized,scope.workflow_head,scope.run_id,scope.run_attempt],[0,0,0,false,IDENTITY_HEAD,String(IDENTITY_RUN),'1'],'source-only actual run');
 equal([identity.source_capsule,scope.source_capsule],[EXPECTED_CAPSULE,EXPECTED_CAPSULE],'exact reviewed source capsule');
 equal(scope.helper_sha256,HELPER_SHA256,'reviewed actual helper');equal(sha256(read('helper-authored-source.stdout')),HELPER_SHA256,'actual Git helper blob');equal(read('checkout.stdout').toString('utf8'),IDENTITY_HEAD+'\n','actual checkout');
 equal([identity.node_version,scope.node_version],['v24.14.0','v24.14.0'],'actual owning Node');equal(identity.node_sha256,scope.node_sha256,'actual Node binary');hash(identity.node_sha256);
 equal([identity.total_helper_budget_ms,scope.total_helper_budget_ms],[720000,720000],'bounded helper');requireThat(BigInt(string(scope.deadline_ns))-BigInt(string(scope.started_ns))===720000000000n,'actual monotonic deadline');requireThat(integer(identity.elapsed_ms)>0&&integer(identity.elapsed_ms)<720000,'completed within total budget');
 const ids=['checkout','helper-authored-source','rustup-version','install','which-rustc','which-cargo','rustc-vv','cargo-version'];let remaining=720000;
 const commands=new Map<string,string[]>();
 for(const id of ids){const intent=json(id+'.intent.json'),completion=json(id+'.completion.json');fields(intent,['argv','cwd','timeout_ms','requested_child_timeout_ms','remaining_budget_ms','max_buffer_bytes'],'actual intent');fields(completion,['status','signal','error','stdout_bytes','stderr_bytes','stdout_sha256','stderr_sha256'],'actual completion');equal([completion.status,completion.signal,completion.error],[0,null,null],'all eight actual commands succeeded');const out=read(id+'.stdout'),err=read(id+'.stderr');equal([completion.stdout_bytes,completion.stderr_bytes,completion.stdout_sha256,completion.stderr_sha256],[out.length,err.length,sha256(out),sha256(err)],'complete raw command bytes');const current=integer(intent.remaining_budget_ms),requested=integer(intent.requested_child_timeout_ms);requireThat(current>0&&current<=remaining,'single decreasing total');remaining=current;equal(requested,id==='install'?600000:60000,'old cap retained');equal(intent.timeout_ms,Math.min(requested,current),'actual cap=min remaining');commands.set(id,array(intent.argv).map(value=>string(value)));}
 const rustc=record(identity.rustc),cargo=record(identity.cargo);for(const tool of[rustc,cargo]){fields(tool,['path','bytes','sha256'],'actual ELF receipt');requireThat(integer(tool.bytes)>64,'actual ELF bytes');hash(tool.sha256);}
 equal(commands.get('checkout'),['/usr/bin/git','rev-parse','HEAD'],'only checkout identity');equal(commands.get('helper-authored-source'),['/usr/bin/git','show',IDENTITY_HEAD+':source-preparation/host-identity.mts'],'actual Git source');
 const rustup=commands.get('rustup-version')?.[0];requireThat(typeof rustup==='string','actual Rustup');equal(commands.get('rustup-version'),[rustup,'--version'],'only Rustup identity');equal(commands.get('install'),[rustup,'toolchain','install','1.100.0','--profile','minimal','--no-self-update'],'only exact pinned tool install');
 for(const name of['rustc','cargo'])equal(commands.get('which-'+name),[rustup,'which','--toolchain','1.100.0',name],'actual owner selection');
 equal(commands.get('rustc-vv'),[rustc.path,'--version','--verbose'],'no compiler product request');equal(commands.get('cargo-version'),[cargo.path,'--version'],'no Cargo build/metadata request');
 const rustcVv=string(identity.rustc_vv),cargoVersion=string(identity.cargo_version);
 equal(read('rustc-vv.stdout').toString('utf8'),rustcVv,'complete rustc stdout');equal(read('cargo-version.stdout').toString('utf8'),cargoVersion,'complete Cargo stdout');
 requireThat(rustcVv.startsWith('rustc 1.100.0 (0ef1bc386 2026-11-09)\n')&&rustcVv.includes('\ncommit-hash: 0ef1bc386059596dada8fb65b50425aab2ea637a\n')&&rustcVv.includes('\nhost: x86_64-unknown-linux-gnu\n')&&rustcVv.includes('\nrelease: 1.100.0\n'),'exact Linux compiler');equal(cargoVersion,'cargo 1.100.0 (3acc79c0c 2026-11-05)\n','exact Cargo');
 equal(sha256(readFileSync(join(root,'source-preparation','linux-identity-46981775067.zip'))),IDENTITY_ARCHIVE_SHA256,'actual GitHub artifact ZIP');
 const artifact=record(array(json('api-artifacts.json').artifacts)[0]);equal([artifact.id,artifact.digest,record(artifact.workflow_run).head_sha],[15660553867,'sha256:'+IDENTITY_ARCHIVE_SHA256,IDENTITY_HEAD],'authenticated artifact metadata');
 return {rustc_sha256:hash(rustc.sha256),cargo_sha256:hash(cargo.sha256),rustc_vv:rustcVv,cargo_version:cargoVersion};
}
