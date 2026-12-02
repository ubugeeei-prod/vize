/** External, source-reviewed build/correctness activation; never invokes performance. */
import{spawnSync}from'node:child_process';
import{existsSync,readFileSync,writeFileSync,mkdirSync,realpathSync,readdirSync}from'node:fs';
import{isAbsolute,join,resolve}from'node:path';
import{createHash}from'node:crypto';
import{fileURLToPath,pathToFileURL}from'node:url';
interface SourcePin{commit:string;tree:string;manifest_sha256:string;tools_sha256:string}
// Filled with real successor identities only after its independent source freeze.
const REVIEWED_SOURCE:SourcePin|null={commit:'c3ae6ebc86d4bd06b7bd4f1d6d71518bccb3c599',tree:'395c147d46185973a48d5f05599b39b54685215a',manifest_sha256:'945adc35585a076ecdfe2691c0a3284b6f1a50f423f3ba5b7bac1f380d62cc6e',tools_sha256:'72d0a2187eb268cb289bfb34af746a6bd5a334c7ca51ac22790efdee871ebcc4'};
const PAYLOAD='tools/benchmarks/qualification/l3-owner-20261203';
function need(value:unknown,message:string):asserts value{if(!value)throw new Error(message);}
function text(value:unknown,label:string):string{need(typeof value==='string'&&value.length>0,label);return value;}
function field(value:unknown,key:string):unknown{need(typeof value==='object'&&value!==null&&!Array.isArray(value),'object required');return Reflect.get(value,key);}
const digest=(bytes:Uint8Array):string=>createHash('sha256').update(bytes).digest('hex');
function reviewed():SourcePin{need(REVIEWED_SOURCE!==null,'source successor has not been frozen; no execution authority');return REVIEWED_SOURCE;}
export async function main(args:readonly string[]):Promise<void>{
 need(process.platform==='linux'&&process.arch==='x64'&&process.version==='v24.14.0','actual Linux x64/owning Node24.14.0 required');
 need(process.env.GITHUB_REPOSITORY==='ubugeeei-prod/vize'&&process.env.GITHUB_REF==='refs/heads/test/l3-owner-build-preflight-repair-20261203','only exact reviewed repository/branch');
 need(process.env.GITHUB_EVENT_NAME==='push'||process.env.GITHUB_EVENT_NAME==='workflow_dispatch','unlisted activation event');
 need(args.length===5&&args[3]==='--output'&&typeof args[4]==='string'&&isAbsolute(args[4]),'closed lane/combine argv');
 const pin=reviewed(),repo=realpathSync(text(process.env.GITHUB_WORKSPACE,'actual workspace')),temp=realpathSync(text(process.env.RUNNER_TEMP,'actual temp'));
 const head=text(process.env.GITHUB_SHA,'actual workflow head'),run=text(process.env.GITHUB_RUN_ID,'actual run'),attempt=text(process.env.GITHUB_RUN_ATTEMPT,'actual attempt');
 need(/^[a-f0-9]{40}$/u.test(head)&&/^[1-9]\d*$/u.test(run)&&/^[1-9]\d*$/u.test(attempt),'canonical source/run identity');
 const mode=args[0];need(mode==='--lane'||mode==='--combine','no measurement/performance activation mode');
 const output=resolve(args[4]);let packet:string|null=null,side:string|null=null;
 if(mode==='--lane'){packet=text(args[1],'packet');side=text(args[2],'side');need(['D','S','Q'].includes(packet)&&['B','C'].includes(side),'exact packet/side');need(output===join(temp,`l3-owner-preflight-${packet}-${side}`),'exact fresh lane evidence root');}
 else{need(args[1]==='--artifacts'&&args[2]===join(temp,'l3-owner-preflight-artifacts')&&output===join(temp,'l3-owner-preflight-join'),'closed read-only join roots');need(!existsSync(output),'fresh join output');mkdirSync(output);}
 const bootstrap=join(output,'activation');need(!existsSync(bootstrap),'refuse reused activation');mkdirSync(bootstrap);
 writeFileSync(join(bootstrap,'scope.json'),JSON.stringify({scope:'all12-build-and-correctness-only',mode,packet,side,workflow_head:head,run,attempt,source_capsule:pin,performance_authorized:false,measurement_windows:0},null,2)+'\n',{flag:'wx'});
 const git=(id:string,argv:readonly string[]):Buffer=>{const result=spawnSync('/usr/bin/git',['-C',repo,...argv],{shell:false,timeout:60000,killSignal:'SIGKILL',maxBuffer:8388608});const out=result.stdout??Buffer.alloc(0),err=result.stderr??Buffer.alloc(0);writeFileSync(join(bootstrap,id+'.stdout'),out,{flag:'wx'});writeFileSync(join(bootstrap,id+'.stderr'),err,{flag:'wx'});writeFileSync(join(bootstrap,id+'.completion.json'),JSON.stringify({argv,status:result.status,signal:result.signal,error:result.error?String(result.error):null,stdout_sha256:digest(out),stderr_sha256:digest(err)})+'\n',{flag:'wx'});need(result.status===0&&!result.signal&&!result.error,'retained source-activation failure');return out;};
 need(git('head',['rev-parse','HEAD']).toString('utf8')===head+'\n','actual workflow source');
 need(git('capsule-tree',['rev-parse',`HEAD:${PAYLOAD}`]).toString('utf8')===pin.tree+'\n','exact transported capsule Git tree');
 const self=readFileSync(fileURLToPath(import.meta.url));need(git('activation-source',['show',head+':.github/scripts/l3-owner-build-activate.mts']).equals(self),'actual activation source equals reviewed Git blob');
 const driver=realpathSync(join(repo,PAYLOAD)),manifest=join(driver,'source-preparation/executable-manifest.json'),manifestBytes=readFileSync(manifest);need(digest(manifestBytes)===pin.manifest_sha256,'exact executable manifest');
 const manifestValue:unknown=JSON.parse(manifestBytes.toString('utf8')),rawFiles=field(manifestValue,'files');need(Array.isArray(rawFiles),'actual manifest file pins');
 const manifestFiles:readonly unknown[]=rawFiles;
 const tools=manifestFiles.filter(value=>field(value,'scope')==='driver'&&field(value,'role')==='tool').map(value=>({path:text(field(value,'path'),'tool path'),sha256:text(field(value,'sha256'),'tool hash')})).sort((a,b)=>Buffer.compare(Buffer.from(a.path),Buffer.from(b.path)));
 need(JSON.stringify(readdirSync(join(driver,'tools')).filter(name=>name.endsWith('.mts')).sort())===JSON.stringify(tools.map(tool=>tool.path.slice('tools/'.length))),'complete frozen tool closure');
 for(const tool of tools){need(/^tools\/[a-z0-9.-]+\.mts$/u.test(tool.path),'closed tool pathname');need(digest(readFileSync(join(driver,tool.path)))===tool.sha256,'physical frozen tool bytes');}
 need(digest(Buffer.from(JSON.stringify(tools)))===pin.tools_sha256,'exact independently pinned tool closure');
 // Import only after physical Git-tree and manifest binding, never arbitrary code.
 const module:unknown=await import(pathToFileURL(join(driver,'tools/build-preflight.mts')).href);
 if(mode==='--lane'){
  const identity:unknown=JSON.parse(readFileSync(join(output,'tools/identity.json'),'utf8'));
  const cargoHome=realpathSync(process.env.CARGO_HOME??join(text(process.env.HOME,'actual tool home'),'.cargo'));
  const config={manifest,B:realpathSync(join(repo,'_owner_sources/B')),C:realpathSync(join(repo,'_owner_sources/C')),driver,output:join(output,'build'),rustc:text(field(field(identity,'rustc'),'path'),'actual rustc'),cargo:text(field(field(identity,'cargo'),'path'),'actual Cargo'),cargo_home:cargoHome,packet,side};
  const execute:unknown=field(module,'executeBuildPreflight');need(typeof execute==='function','scoped build controller export');
  const result:unknown=await Reflect.apply(execute,undefined,[config]);writeFileSync(join(output,'lane-result.json'),JSON.stringify(result)+'\n',{flag:'wx'});
 }else{
  const artifacts=realpathSync(text(args[2],'actual artifacts'));
  const names=['D','S','Q'].flatMap(p=>['B','C'].map(s=>`l3-owner-preflight-${run}-${attempt}-${p}-${s}`));
  need(JSON.stringify(readdirSync(artifacts).sort())===JSON.stringify([...names].sort()),'exact six same-run lane artifacts');
  const combine:unknown=field(module,'combineBuildPreflight');need(typeof combine==='function','read-only join export');
  const result:unknown=await Reflect.apply(combine,undefined,[{manifest,lanes:names.map(name=>realpathSync(join(artifacts,name,'build')))}]);writeFileSync(join(output,'validation.json'),JSON.stringify(result)+'\n',{flag:'wx'});
 }
}
const entry=process.argv[1];if(entry!==undefined&&import.meta.url===pathToFileURL(resolve(entry)).href){main(process.argv.slice(2)).catch((error:unknown)=>{process.stderr.write((error instanceof Error?error.stack??error.message:String(error))+'\n');process.exitCode=1;});}
