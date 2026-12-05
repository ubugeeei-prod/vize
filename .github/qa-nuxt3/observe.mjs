import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const scripts=path.dirname(fileURLToPath(import.meta.url));
const manifestBytes=fs.readFileSync(path.join(scripts,'manifest.json'));
const manifest=JSON.parse(manifestBytes);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(manifest.mode,'strict-public-baseline');
assert.equal(manifest.version,'0.843.0');
assert.equal(process.env.GITHUB_ACTIONS,'true','Run this observer on Actions only');
assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
assert.equal(process.env.GITHUB_REF,'refs/heads/diag/qa2-published-nuxt3-baseline-v843-20261205');
assert(process.env.RUNNER_TEMP,'Hosted RUNNER_TEMP is required');
const temporary=fs.realpathSync(process.env.RUNNER_TEMP);
const root=path.join(temporary,'public-consumer-nuxt3-v843');
const evidence=path.join(temporary,'public-evidence-nuxt3-v843');
fs.mkdirSync(evidence);
const save=(name,data)=>fs.writeFileSync(path.join(evidence,name),typeof data==='string'?data:JSON.stringify(data,null,2)+'\n');
const commands=[];
const cleanEnv={...process.env,CI:'1',NUXT_TELEMETRY_DISABLED:'1',NO_COLOR:'1'};
delete cleanEnv.GH_TOKEN;delete cleanEnv.GITHUB_TOKEN;
function run(id,command,args,{cwd=root,github=false,timeout=300000}={}){
 const startedAt=new Date().toISOString();
 const result=spawnSync(command,args,{cwd,encoding:'utf8',timeout,maxBuffer:32*1024*1024,env:github?{...cleanEnv,GH_TOKEN:process.env.GH_TOKEN}:cleanEnv});
 save(`${id}.stdout`,result.stdout??'');save(`${id}.stderr`,result.stderr??'');
 const row={id,command,args,cwd,startedAt,endedAt:new Date().toISOString(),status:result.status,signal:result.signal,error:result.error?.message??null};
 commands.push(row);save('commands.json',commands);console.log(JSON.stringify(row));
 assert.equal(result.error,undefined,id);assert.equal(result.signal,null,id);assert.equal(result.status,0,id);
 return result;
}
save('authority.json',{mode:manifest.mode,version:manifest.version,tag:manifest.tagCommit,sourceParent:manifest.sourceParent,manifestSha256:hash(manifestBytes),runner:{node:process.version,platform:process.platform,arch:process.arch,os:os.release(),image:process.env.ImageVersion},workflow:{sha:process.env.GITHUB_SHA,ref:process.env.GITHUB_REF,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT},productAcceptance:false,boundary:'Actual published Nuxt module only. Initial hydration and host-owned metadata are positive controls; old public HMR must retain meta-one without process/module restart.'});
save('manifest.json',manifest);
try{
 assert.equal(hash(fs.readFileSync(path.join(scripts,'observe.mjs'))),manifest.observerSha256,'Observer identity');
 const metadata=run('published-tag','gh',['api',`repos/ubugeeei-prod/vize/commits/v${manifest.version}`],{cwd:temporary,github:true,timeout:30000});
 const tag=JSON.parse(metadata.stdout);save('source-receipt.json',tag);
 assert.equal(tag.sha,manifest.tagCommit);assert.deepEqual(tag.parents.map(row=>row.sha),[manifest.sourceParent]);
 fs.mkdirSync(root);
 for(const file of manifest.fixtures){
  const input=path.join(scripts,'fixture',file.path),bytes=fs.readFileSync(input);
  assert.equal(bytes.length,file.bytes);assert.equal(hash(bytes),file.sha256,file.path);
  const destination=path.join(root,file.path);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,bytes);
 }
 assert(!fs.existsSync(path.join(root,'node_modules')),'Consumer is fresh before install');
 run('prepare',process.execPath,[path.join(root,'prepare.mjs'),manifest.version]);
 run('npm-install','npm',['install','--no-audit','--no-fund']);
 const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json')));
 for(const [name,version]of Object.entries({'@vizejs/nuxt':manifest.version,nuxt:'3.19.3',vue:'3.5.43','@playwright/test':'1.65.0'})){
  const entry=lock.packages[`node_modules/${name}`];assert.equal(entry.version,version,name);assert.equal(entry.link,undefined);
  assert.match(entry.resolved,/^https:\/\/registry\.npmjs\.org\//);assert.match(entry.integrity,/^sha512-/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'node_modules',name,'package.json'))).version,version);
 }
 for(const [location,entry]of Object.entries(lock.packages).filter(([location])=>/(?:^|\/)node_modules\/(?:vize|@vizejs\/[^/]+)$/.test(location))){
  assert.equal(entry.version,manifest.version,location);assert.equal(entry.link,undefined);assert.match(entry.resolved,/^https:\/\/registry\.npmjs\.org\//);assert.match(entry.integrity,/^sha512-/);
 }
 save('package-identities.json',Object.entries(lock.packages).map(([location,entry])=>({location,version:entry.version,resolved:entry.resolved,integrity:entry.integrity,link:entry.link})));
 run('registry-module','npm',['view',`@vizejs/nuxt@${manifest.version}`,'version','dist','gitHead','--json']);
 const browserCli=path.join(root,'node_modules/@playwright/test/cli.js');
 assert(fs.realpathSync(browserCli).startsWith(root+path.sep));
 save('browser-provider.json',{package:'@playwright/test',version:'1.65.0',cli:browserCli,sha256:hash(fs.readFileSync(browserCli))});
 run('browser-install',process.execPath,[browserCli,'install','--with-deps','chromium']);
 run('nuxt3-browser-baseline',process.execPath,[path.join(root,'smoke.mjs'),'--baseline']);
 const receipt=JSON.parse(fs.readFileSync(path.join(root,'receipt.json')));
 assert.equal(receipt.version,manifest.version);assert.equal(receipt.baseline,true);assert.equal(receipt.passed,false);
 assert.equal(receipt.error,undefined);assert.equal(receipt.noRestart,true);assert.deepEqual(receipt.errors,[]);
 assert.deepEqual(receipt.initial,{counter:'1',clientMeta:'meta-one',server:{status:200,value:'meta-one'}});
 assert.deepEqual(receipt.after,{clientMeta:'meta-one',server:{status:200,value:'meta-one'}});
 assert.deepEqual(receipt.hostMetadata,{status:200,client:'host-owned',server:'host-owned'});
 save('calibration.json',{version:manifest.version,sourceTag:manifest.tagCommit,sourceParent:manifest.sourceParent,initialHydration:'positive-green',hostMetadata:'positive-green',metadataHmr:'strict-known-red',noRestart:true,productAcceptance:false,receipt});
}catch(error){save('failure.json',{message:error.message,stack:error.stack});process.exitCode=1;}
finally{
 for(const name of ['package.json','package-lock.json','receipt.json','dev.log','initial-server.html','edited-server.html','host-owned-server.html']){
  const file=path.join(root,name);if(fs.existsSync(file))fs.copyFileSync(file,path.join(evidence,name));
 }
 const edited=path.join(root,'app/pages/index.vue');if(fs.existsSync(edited))fs.copyFileSync(edited,path.join(evidence,'edited-page.vue'));
}
