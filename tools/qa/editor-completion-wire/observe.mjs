import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const root = process.cwd();
const output = process.env.QA_DIAGNOSTIC_OUTPUT;
assert(output);
fs.mkdirSync(output, {recursive: true});
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const jsonBytes = value => value === undefined ? 0 : Buffer.byteLength(JSON.stringify(value));
const write = (file, value) => fs.writeFileSync(path.join(output, file), JSON.stringify(value, null, 2) + '\n');
const source = execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim();
assert.equal(source, '85d48c54d25ef5f3f018601b0ddb2b8189db3005');
const files = ['tests/differential/lsp-history.ts', 'tests/differential/lsp-history-values.ts',
  'tests/differential/lsp-wire.ts', 'tests/_fixtures/differential/lsp-history/member-completion-without-vue-extras-3936/case.json'];
const sourceFiles = Object.fromEntries(files.map(file => [file, sha(fs.readFileSync(path.join(root,file)))]));
write('source-preflight.json',{qualificationCredit:false,source,sourceFiles,node:process.version,
  driver:process.env.QA_DRIVER_SHA,argv:['lsp']});
const {LspWire} = await import(pathToFileURL(path.join(root,'tests/differential/lsp-wire.ts')).href);
const {runHistoryCase, loadHistoryManifest} = await import(pathToFileURL(path.join(root,'tests/differential/lsp-history.ts')).href);
const {sourceLspRuntimeEnvironment} = await import(pathToFileURL(path.join(root,'tests/tooling/support/lsp/runtime-environment.ts')).href);
const environment = sourceLspRuntimeEnvironment(root);
assert(environment.CORSA_PATH);
const provider = {path:environment.CORSA_PATH, sha256:sha(fs.readFileSync(environment.CORSA_PATH)),
  version:execFileSync(environment.CORSA_PATH,['--version'],{encoding:'utf8'}).trim()};
assert.match(provider.version,/7\.0\.2/);
assert.equal(provider.sha256,'4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4');
const binaries = [
  {name:'old', root:process.env.QA_OLD_BINARY_ROOT, run:47482829268, artifact:15917531278,
    source:'fb965d71fde04717170fd936b9abd8e60869ce7b', sha256:'bb0e89d41f4f37315cbd61648bfc20f32d601cc9fff07cf0b9d073a9f4328922'},
  {name:'current', root:process.env.QA_CURRENT_BINARY_ROOT, run:47492254941, artifact:15921565343,
    source, sha256:'dc4bdf8c94f470e9c2fdf362e159264c0a3fd8efee8b9a77629a0e05f873983d'},
];
function findBinary(directory) {
  const found = [];
  const walk = directory => {
    for (const entry of fs.readdirSync(directory,{withFileTypes:true})) {
      const file=path.join(directory,entry.name);
      if(entry.isDirectory())walk(file);
      else if(entry.name==='vize')found.push(file);
    }
  };
  walk(directory);
  assert.equal(found.length,1);
  return found[0];
}
const failures=[];
for(const binary of binaries) {
  binary.path=findBinary(binary.root);
  assert.equal(sha(fs.readFileSync(binary.path)),binary.sha256);
  fs.chmodSync(binary.path,0o755);
  binary.version=execFileSync(binary.path,['--version'],{encoding:'utf8'}).trim();
  binary.artifactMetadata=JSON.parse(execFileSync('gh',['api',`repos/ubugeeei-prod/vize/actions/artifacts/${binary.artifact}`],{encoding:'utf8'}));
  assert.equal(binary.artifactMetadata.workflow_run.id,binary.run);
}
write('identity.json',{schema:'vize.editor.completion-wire-diagnostic.v1', qualificationCredit:false,
  driver:process.env.QA_DRIVER_SHA,source,sourceFiles,provider,binaries,node:process.version,argv:['lsp']});
const {data,expected}=loadHistoryManifest(root).cases.find(({data})=>data.id==='lsp/fix-history/member-completion-without-vue-extras-3936');
assert(data);
write('original-case.json',data);
write('previous-expected.json',expected);
let active;
const stop=LspWire.prototype.stop;
LspWire.prototype.stop=async function(...args) {
  const save=()=> {
    for(const [name,chunks] of [['client',this.clientChunks],['server',this.serverChunks],['stderr',this.stderrChunks]])
      fs.writeFileSync(path.join(output,`${active}-${name}.bin`),Buffer.concat(chunks));
    write(`${active}-transport.json`,{exitStatus:this.exitStatus,signal:this.signal,processError:this.processError,serverBytes:this.serverBytes});
  };
  save();
  try{return await stop.apply(this,args);}finally{save();}
};
for(const binary of binaries) {
  active=binary.name;
  try {
    // The unchanged capture mode stops after two identical results.
    // MAX_BYTES and original expected data remain unchanged.
    const result=await runHistoryCase(data,binary.path,{capture:true});
    write(`${active}-records.json`,result.records);
  } catch(error) {
    write(`${active}-error.json`,{message:String(error),stack:error.stack});
    failures.push({binary:active,message:String(error)});
  }
}
function frames(bytes) {
  let at=0;const rows=[];
  while(at<bytes.length) {
    const separator=bytes.indexOf('\r\n\r\n',at);
    if(separator<0)return {rows,completeFrameBytes:at,tailBytes:bytes.length-at,tail:{state:'partial-header'}};
    const header=bytes.subarray(at,separator).toString('ascii');
    const length=Number(/^Content-Length:\s*(\d+)$/im.exec(header)?.[1]);assert(Number.isSafeInteger(length));
    const end=separator+4+length;
    if(end>bytes.length)return {rows,completeFrameBytes:at,tailBytes:bytes.length-at,
      tail:{state:'partial-body',declaredBodyBytes:length,receivedBodyBytes:bytes.length-separator-4}};
    rows.push({bodyBytes:length,message:JSON.parse(bytes.subarray(separator+4,end).toString('utf8'))});at=end;
  }
  return {rows,completeFrameBytes:at,tailBytes:0,tail:{state:'complete'}};
}
for(const binary of binaries) {
  const bytes=fs.readFileSync(path.join(output,`${binary.name}-server.bin`));
  const decoded=frames(bytes);
  const rows=decoded.rows.flatMap(({bodyBytes,message})=> {
    const result=message.result;
    const items=Array.isArray(result)?result:result?.items;
    if(!Array.isArray(items)||!items.some(item=>typeof item?.label==='string'))return [];
    const wrapped=items.flatMap(item=> {
      const payload=item.data?.vizeCompletion;
      if(!payload)return [];
      return [{label:item.label,itemBytes:jsonBytes(item),wrapperBytes:jsonBytes(item.data),
        opaqueBytes:jsonBytes(payload.item.data),rawBytes:jsonBytes(payload.item),
        opaqueState:!Object.hasOwn(payload.item,'data')?'absent':payload.item.data===null?'null':'present',
        rawFieldBytes:Object.fromEntries(Object.entries(payload.item).map(([key,value])=>[key,jsonBytes(value)])),
        wrapperFieldBytes:Object.fromEntries(Object.entries(payload).filter(([key])=>key!=='item').map(([key,value])=>[key,jsonBytes(value)]))}];
    });
    return [{id:message.id,bodyBytes,candidates:items.length,labels:items.map(item=>item.label),wrapped:wrapped.length,
      wrapperBytes:wrapped.reduce((sum,item)=>sum+item.wrapperBytes,0),opaqueBytes:wrapped.reduce((sum,item)=>sum+item.opaqueBytes,0),perItem:wrapped}];
  });
  write(`${binary.name}-byte-breakdown.json`,{wireBytes:bytes.length,wireSha256:sha(bytes),
    completeFrameBytes:decoded.completeFrameBytes,tailBytes:decoded.tailBytes,tail:decoded.tail,rows});
  console.log(JSON.stringify({name:binary.name,wireBytes:bytes.length,responses:rows.map(({id,bodyBytes,candidates,wrapped,wrapperBytes,opaqueBytes})=>({id,bodyBytes,candidates,wrapped,wrapperBytes,opaqueBytes}))}));
}
assert.deepEqual(Object.fromEntries(files.map(file=>[file,sha(fs.readFileSync(path.join(root,file)))])),sourceFiles);
assert.equal(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(),'');
write('complete.json',{qualificationCredit:false,sourceFilesUnchanged:true,productionSourceUnchanged:true,failures});
assert.deepEqual(failures,[],'observations failed; raw bytes and complete-prefix breakdowns are preserved');
