// Public executable + authenticated external Go host; no source build or install.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {LspWire,decodeFrames,frameMessage} from './lsp-wire.ts';
import {decodeNativeFrames} from './native-frames.mjs';

const directory=path.dirname(fileURLToPath(import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const nativeSha='77dd575e73107c00cc95cbccc3764ab7210089b5634f75e219b61632bd5d230b';
const upstream='d6c4afddb2c55f4a9dea7b59293a99a8fdea1799';
const parserPins={'lsp-wire.ts':'88934c62469259e8acac42ce188a4b1fdb4903cf0321e45f769dbd22493d5bd5',
  'lsp-types.ts':'1059b02d1abafdca2600e561b23dc2e15cf2a3130f258ba223b930753f4798fa'};
for(const [file,digest]of Object.entries(parserPins))assert.equal(sha(fs.readFileSync(path.join(directory,file))),digest);
const fixtureBytes=fs.readFileSync(path.join(directory,'original-inputs.json'));
assert.equal(sha(fixtureBytes),'b7320de07c5f04c5e674c8d89bf5f69bf1a8db20e153236c1046cd2ab11dde40');
const fixture=JSON.parse(fixtureBytes);
for(const input of fixture.files)assert.equal(sha(input.text),input.sha256);

if(process.argv[2]==='--parser-check'){
  const a={jsonrpc:'2.0',id:0,result:'雪🧭'},b={jsonrpc:'2.0',method:'initialized',params:{}};
  const bytes=Buffer.concat([frameMessage(a),frameMessage(b)]);
  assert.deepEqual(decodeFrames(bytes).messages,[a,b]);
  assert.throws(()=>decodeFrames(bytes.subarray(0,bytes.length-1)));
  assert.equal(decodeFrames(bytes.subarray(0,bytes.length-1),false).messages.length,1);
  console.log('Pinned existing LSP parser: Unicode / multiple frames / strict truncation PASS');
}else{
  assert(process.argv[2],'usage: node verify.mjs config.json | --parser-check');
  await run(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));
}

async function run(config){
  assert.equal(config.schema,'vize.public.protocol7-unparsed.config.v1');
  assert.equal(process.platform,'linux','qualified77dd is the authenticated Linux host');
  assert.equal(process.arch,'x64');
  assert.match(config.version,/^\d+\.\d+\.\d+$/);
  for(const digest of [config.publicNativeSha256,config.publicArtifactReceiptSha256,
    config.qualifiedLibrariesSha256])assert.match(digest,/^[a-f0-9]{64}$/);
  assert.match(config.releaseSource,/^[a-f0-9]{40}$/);
  const output=path.resolve(config.output);
  assert(!fs.existsSync(output)||fs.readdirSync(output).length===0,'output must be new or empty: no stale native witness');
  fs.mkdirSync(output,{recursive:true});
  const write=(name,value)=>fs.writeFileSync(path.join(output,name),JSON.stringify(value,null,2)+'\n');
  const publicNative=fs.realpathSync(config.publicNative),qualified=fs.realpathSync(config.qualifiedNative);
  assert(fs.statSync(publicNative).isFile()&&fs.statSync(qualified).isFile());
  assert.equal(sha(fs.readFileSync(publicNative)),config.publicNativeSha256);
  assert.equal(sha(fs.readFileSync(qualified)),nativeSha);
  const version=(file)=>execFileSync(file,['--version'],{encoding:'utf8',timeout:10000}).trim();
  assert.equal(version(publicNative),'vize '+config.version,'a source -dev CLI cannot satisfy this public contract');
  assert.equal(version(qualified),'Version 7.1.0-dev');
  const pkgBytes=fs.readFileSync(config.publicPackageJson),pkg=JSON.parse(pkgBytes);
  assert.equal(pkg.name,'vize');assert.equal(pkg.version,config.version);
  const authBytes=fs.readFileSync(config.publicArtifactReceipt);
  assert.equal(sha(authBytes),config.publicArtifactReceiptSha256);
  const libsBytes=fs.readFileSync(config.qualifiedLibraries);
  assert.equal(sha(libsBytes),config.qualifiedLibrariesSha256);
  const libs=JSON.parse(libsBytes);
  assert.equal(libs.schema,'vize.qualified-go-libraries.v1');
  assert.equal(libs.upstream,upstream);assert.equal(libs.nativeSha256,nativeSha);
  const actualLibraries=fs.readdirSync(path.dirname(qualified)).filter(n=>/^lib.*\.d\.ts$/.test(n)).sort();
  assert.deepEqual(libs.files.map(x=>x.file),actualLibraries);
  for(const file of ['lib.es5.d.ts','lib.es2022.d.ts','lib.dom.d.ts'])assert(actualLibraries.includes(file));
  for(const item of libs.files){assert.match(item.file,/^lib[a-zA-Z0-9_.-]*\.d\.ts$/);
    assert.equal(sha(fs.readFileSync(path.join(path.dirname(qualified),item.file))),item.sha256);}
  const proxy=path.join(output,'native-wire-proxy');
  fs.copyFileSync(path.join(directory,'native-wire-proxy.mjs'),proxy);fs.chmodSync(proxy,0o755);
  execFileSync(process.execPath,['--check',proxy]);
  const identity={schema:'vize.public.protocol7-unparsed.identity.v1',releaseSource:config.releaseSource,
    version:config.version,publicNative,publicNativeSha256:config.publicNativeSha256,
    packageJsonSha256:sha(pkgBytes),externalPublicAuthReceiptSha256:sha(authBytes),
    externalPublicAuthReceipt:JSON.parse(authBytes),qualified:{path:qualified,sha256:nativeSha,
      upstream,version:version(qualified),librariesReceiptSha256:sha(libsBytes),libraries:libs},
    fixtureSha256:sha(fixtureBytes),fixtureSource:fixture.source,originalTest:fixture.test,
    parserPins,proxySha256:sha(fs.readFileSync(proxy)),runnerSha256:sha(fs.readFileSync(fileURLToPath(import.meta.url))),
    initializationOptions:fixture.initializationOptions,node:process.version,
    scope:'Published Vize original2 unfinished-script wire behavior with qualified Go77dd; whole-product native qualification and CM41 full remain separate.'};
  write('identity.json',identity);
  const rows=[];
  for(const name of ['syntax','carry'])rows.push(await oneCase(name,{config,output,write,publicNative,qualified,proxy}));
  const result={schema:'vize.public.protocol7-unparsed.result.v1',version:config.version,
    releaseSource:config.releaseSource,publicNativeSha256:config.publicNativeSha256,
    qualifiedNativeSha256:nativeSha,fixtureSha256:sha(fixtureBytes),rows,
    behaviorAccepted:rows.every(row=>row.accepted),requiresExternalPublicArtifactAuthentication:true,
    wholeProductNativeQualification:false,cm41FullQualification:false};
  write('result.json',result);console.log(JSON.stringify({version:config.version,
    behaviorAccepted:result.behaviorAccepted,cases:rows.map(({name,accepted,error})=>({name,accepted,error}))}));
  assert(result.behaviorAccepted,'Original2 protocol7 public wire cases failed; raw evidence is preserved');
}

function rangeOf(source,needle){
  const offset=source.indexOf(needle);assert(offset>=0);
  const before=source.slice(0,offset).split('\n'),line=before.length-1,character=before.at(-1).length;
  return{start:{line,character},end:{line,character:character+needle.length}};
}
function tuple(diagnostics){return diagnostics.map(({source,code,message,range})=>({source:source??'',code:code??null,message,range}));}
function syntax(source){return {source:'vize/types',code:1434,message:'Unexpected keyword or identifier.',range:rangeOf(source,'cou')};}
function wrong(source){return [
  {source:'vize/types',code:2322,message:"Type 'ComputedRef<number>' is not assignable to type 'number'.",range:rangeOf(source,'wrong')},
  {source:'vize/types',code:6133,message:"'wrong' is declared but its value is never read.",range:rangeOf(source,'wrong')},
];}

async function oneCase(name,{config,output,write,publicNative,qualified,proxy}){
  const root=fs.mkdtempSync(path.join(output,name+'-project-'));
  const parent=fixture.files.find(x=>x.file==='src/Parent.vue').text;
  const source=name==='syntax'?parent:parent.replace('cou step;','const wrong: number = doubled;');
  for(const input of fixture.files){const file=path.join(root,input.file);fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,input.file==='src/Parent.vue'?source:input.text);}
  const configText='export default { vue: '+JSON.stringify({typeChecker:{corsaPath:proxy}})+' };';
  fs.writeFileSync(path.join(root,'vite.config.mjs'),configText);
  const env={...process.env};for(const key of ['CORSA_PATH','CORSA_EXECUTABLE','TSGO_PATH','TSGO_EXECUTABLE',
    'TSRS_PATH','TSRS_EXECUTABLE','VIZE_TEST_TSGO_PATH','VIZE_TEST_DISABLE_TSGO'])delete env[key];
  const nativeWire=path.join(output,name+'-native');
  Object.assign(env,{CORSA_PATH:proxy,QA_NATIVE_REAL:qualified,QA_NATIVE_WIRE:nativeWire});
  const uri=pathToFileURL(path.join(root,'src/Parent.vue')).href,workspaceUri=pathToFileURL(root).href;
  const wire=new LspWire(publicNative,['lsp'],root,env);
  const receive=wire.receive.bind(wire);wire.receive=message=>{receive(message);
    if(message.id!==undefined&&typeof message.method==='string')wire.send({jsonrpc:'2.0',id:message.id,result:null});};
  const row={name,accepted:false,uri,cliPid:wire.child.pid,sourceDiskV1Sha256:sha(source),
    inputHashes:fixture.files.map(input=>({file:input.file,sha256:sha(input.file==='src/Parent.vue'?source:input.text)})),
    runtimeConfigSha256:sha(configText),publications:[],error:null};
  const awaitVector=async(version,expected)=>{
    const event=await wire.waitFor(message=>message.method==='textDocument/publishDiagnostics'&&
      message.params?.uri===uri&&message.params?.version===version&&
      Array.isArray(message.params?.diagnostics)&&isDeepStrictEqual(tuple(message.params.diagnostics),expected),45000);
    row.publications.push({version,expected,actual:event.params.diagnostics});
  };
  try{
    const initialize=await wire.request('initialize',{processId:process.pid,rootUri:workspaceUri,
      capabilities:{textDocument:{publishDiagnostics:{versionSupport:true}}},
      initializationOptions:fixture.initializationOptions,workspaceFolders:[{uri:workspaceUri,name:path.basename(root)}]});
    assert(initialize.result?.capabilities);wire.notify('initialized',{});
    wire.notify('textDocument/didOpen',{textDocument:{uri,languageId:'vue',version:1,text:source}});
    if(name==='syntax')await awaitVector(1,[syntax(source)]);
    else{
      await awaitVector(1,wrong(source));
      const line=rangeOf(source,'const wrong').start.line;
      const changed=source.replace('  const wrong','  cou step;\n  const wrong');
      const edit={range:{start:{line,character:0},end:{line,character:0}},text:'  cou step;\n'};
      row.edit={version:2,contentChanges:[edit],sourceAfterSha256:sha(changed)};
      wire.notify('textDocument/didChange',{textDocument:{uri,version:2},contentChanges:[edit]});
      await awaitVector(2,[syntax(changed),...wrong(changed)]);
      assert.equal(sha(fs.readFileSync(path.join(root,'src/Parent.vue'))),sha(source),'carry edit stays unsaved');
    }
    await wire.finish();
    assert.equal(decodeFrames(Buffer.concat(wire.serverChunks)).consumed,Buffer.concat(wire.serverChunks).length);
    row.nativeProof=nativeProof(nativeWire,wire.child.pid,config.publicNativeSha256);
    row.accepted=true;
  }catch(error){row.error=String(error);try{await wire.finish()}catch{};}
  finally{
    await wire.stop().catch(()=>{});
    for(const [label,chunks]of[['client',wire.clientChunks],['server',wire.serverChunks],['stderr',wire.stderrChunks]])
      fs.writeFileSync(path.join(output,`${name}-${label}.bin`),Buffer.concat(chunks));
    row.exit={code:wire.exitStatus,signal:wire.signal,error:wire.processError};
    write(name+'-messages.json',wire.messages);write(name+'-result.json',row);
  }
  return row;
}

function nativeProof(directory,cliPid,publicSha){
  const witnesses=[];
  for(const entry of fs.readdirSync(directory)){
    const root=path.join(directory,entry),file=path.join(root,'process.json');if(!fs.existsSync(file))continue;
    const processInfo=JSON.parse(fs.readFileSync(file));if(!processInfo.args.includes('--api'))continue;
    assert.equal(processInfo.nativeSha256,nativeSha);assert.equal(processInfo.parentPid,cliPid);
    assert.equal(processInfo.parentSha256,publicSha);
    const input=decodeNativeFrames(fs.readFileSync(path.join(root,'stdin.bin')));
    const output=decodeNativeFrames(fs.readFileSync(path.join(root,'stdout.bin')));
    assert.equal(input.tailBytes,0);assert.equal(output.tailBytes,0);
    const version7=output.frames.filter(x=>x.kind===4&&x.method==='getSourceFile'&&x.payload.length>=4&&x.payload.readUInt32BE(0)===7);
    if(!version7.length)continue;
    const methods=['getSyntacticDiagnostics','getSemanticDiagnostics','getSuggestionDiagnostics'];
    const requests=input.frames.filter(x=>x.kind===1&&methods.includes(x.method)).map(x=>({method:x.method,params:JSON.parse(x.payload)}));
    for(const request of requests){assert.equal(request.params.file,undefined);assert.equal(request.params.files?.length,1);
      assert(request.params.files[0].endsWith('/src/Parent.vue.ts'));}
    assert(methods.every(method=>requests.some(x=>x.method===method)));
    witnesses.push({processInfo,protocol7SourceResponses:version7.length,requests,
      inputTailBytes:input.tailBytes,outputTailBytes:output.tailBytes,
      inputSha256:sha(fs.readFileSync(path.join(root,'stdin.bin'))),outputSha256:sha(fs.readFileSync(path.join(root,'stdout.bin')))});
  }
  assert(witnesses.length,'actual published CLI must own protocol7 API calls with selected-files requests');
  return witnesses;
}
