import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {makePublicWire,savePublicWire,versionProbe} from './transport.mjs';
import {completionProfile,requiredAncestor,runUntitledProfiles} from './untitled.mjs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const args=Object.fromEntries(process.argv.slice(2).reduce((rows,value,index,array)=>index%2?rows:[...rows,[value.slice(2),array[index+1]]],[]));
for(const key of ['binary','binary-sha256','native','vue','output','release','source'])assert(args[key],`--${key} required`);
assert.match(args.source,/^[a-f0-9]{40}$/,'the external release gate must bind its exact tag source');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(sha(fs.readFileSync(args.binary)),args['binary-sha256']);
const nativeHash=sha(fs.readFileSync(args.native));
const pins={'linux-x64':'4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4','darwin-arm64':'a82f731365ad69d5c4c15f5e18fba4584bf3b7b839960172a76c3462b5114bf2'};
assert.equal(nativeHash,pins[`${process.platform}-${process.arch}`]);
assert.equal(execFileSync(args.native,['--version'],{encoding:'utf8',timeout:10000}).trim(),'Version 7.0.2');
fs.mkdirSync(args.output,{recursive:true});
const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'vize-public-completion-'))),file=path.join(root,'App.vue'),uri=pathToFileURL(file).href;
fs.mkdirSync(path.join(root,'node_modules'));
for(const [name,target]of[['vue',args.vue],['@vue',path.join(path.dirname(args.vue),'@vue')]])fs.symlinkSync(target,path.join(root,'node_modules',name),'dir');
fs.writeFileSync(path.join(root,'tsconfig.json'),JSON.stringify({compilerOptions:{strict:true,module:'ESNext',target:'ESNext',moduleResolution:'Bundler'},include:['**/*.vue']}));
const env={...process.env,CORSA_PATH:args.native};for(const key of ['CORSA_BIN','CORSA_EXECUTABLE','TSGO_PATH','TSGO_EXECUTABLE','TSRS_PATH','TSRS_EXECUTABLE'])delete env[key];
const transport=makePublicWire(args.binary,['lsp'],root,env),wire=transport.wire;
const {request,notify}=transport;
const write=(name,value)=>fs.writeFileSync(path.join(args.output,name),JSON.stringify(value,null,2)+'\n');
let finalFraming=null,finalVersion=null,untitledProfiles=null;
const position=(text,offset)=>{const before=text.slice(0,offset);return{line:before.split('\n').length-1,character:offset-before.lastIndexOf('\n')-1};};
const items=value=>Array.isArray(value)?value:value?.items??[];
const complete=(text,offset=text.indexOf('</script>'))=>request('textDocument/completion',{textDocument:{uri},position:position(text,offset),context:{triggerKind:1}}).then(items);
const waitFor=transport.waitFor;
const open=async(text,version=1)=>{fs.writeFileSync(file,text);notify('textDocument/didOpen',{textDocument:{uri,languageId:'vue',version,text}});await waitFor(message=>message.method==='textDocument/publishDiagnostics'&&message.params?.uri===uri&&message.params?.version===version);};
const doc='Public completion documentation one.',nextDoc='Public completion documentation two.';
const source=comment=>`<script setup lang="ts">\n/** ${comment} */\nfunction greetVisitor(name: string): string { return name; }\nconst value = greetVis\n</script>`;
const owned=['__vizeComponentGlobalHtmlAttrs','__vizeDirective','__vizeDirectiveBindingRest','__vizeDirectiveTail','__vizeNativeElementProp','__vizeRegisteredDirective','__vizeVaporDirective','__vize_defineEmits','__vize_defineExpose','__vize_defineModel','__vize_defineProps','__vize_defineSlots','__vize_useTemplateRef','__vize_withDefaults'];
const results=[];const check=async(name,fn)=>{try{await fn();results.push({name,passed:true});}catch(error){results.push({name,passed:false,error:String(error)});}write('results.json',results);};
let first,current;
try{
 const initialized=await request('initialize',{processId:process.pid,rootUri:pathToFileURL(root).href,capabilities:{textDocument:{completion:{completionItem:{documentationFormat:['markdown']}}}},initializationOptions:{editor:true,lint:false,typecheck:true},workspaceFolders:[{uri:pathToFileURL(root).href,name:'public-completion'}]});
 assert.equal(initialized.capabilities.completionProvider.resolveProvider,true);notify('initialized',{});await open(source(doc));
 await check('owned ambient helpers do not leak',async()=>{const value=await complete(source(doc));assert.deepEqual(value.filter(item=>owned.includes(item.label)).map(item=>item.label),[]);first=value.find(item=>item.label==='greetVisitor');assert(first);});
 await check('legacy client data resolves docs and preserves insertion identity',async()=>{first??=(await complete(source(doc))).find(item=>item.label==='greetVisitor');assert(first?.data);const resolved=await request('completionItem/resolve',first);assert(JSON.stringify(resolved.documentation).includes(doc));const omit=value=>Object.fromEntries(Object.entries(value).filter(([key])=>!['detail','documentation'].includes(key)));assert.deepEqual(omit(resolved),omit(first));});
 notify('textDocument/didChange',{textDocument:{uri,version:2},contentChanges:[{text:source(nextDoc)}]});await waitFor(message=>message.method==='textDocument/publishDiagnostics'&&message.params?.uri===uri&&message.params?.version===2);
 await check('stale items cannot resolve a newer document',async()=>{assert(first?.data);assert.deepEqual(await request('completionItem/resolve',first),first);current=(await complete(source(nextDoc))).find(item=>item.label==='greetVisitor');assert(current?.data);const resolved=await request('completionItem/resolve',current);assert(JSON.stringify(resolved.documentation).includes(nextDoc));assert(!JSON.stringify(resolved.documentation).includes(doc));});
 notify('textDocument/didClose',{textDocument:{uri}});
 for(const [index,body]of['','\r\n'].entries())await check(`empty setup macro retains snippet ${index}`,async()=>{const text=`<script setup lang="ts">${body}</script>`;await open(text,3+index);const value=(await complete(text)).find(item=>item.label==='defineProps');assert(value?.insertText?.includes('$1'));assert.equal(value.insertTextFormat,2);notify('textDocument/didClose',{textDocument:{uri}});});
 await check('an authored shadow of an owned helper survives',async()=>{const text='<script setup lang="ts">const __vizeDirective = 1; const value = __vizeDir</script>';await open(text,5);const value=await complete(text);assert(value.some(item=>item.label==='__vizeDirective'));notify('textDocument/didClose',{textDocument:{uri}});});
 await transport.finish();
 untitledProfiles=await runUntitledProfiles({binary:args.binary,root,env,output:args.output,check,owned});
}finally{
 try{finalFraming=await savePublicWire(wire,args.output)}finally{
  // A failing or hanging version probe cannot prevent raw/process evidence above.
  finalVersion=versionProbe(args.binary);
  write('identity.json',{releaseLabel:args.release,releaseSource:args.source,completionProfile,requiredAncestor,sourceAncestryVerifiedByConsumer:false,externalSourceGateRequired:{source:args.source,requiredAncestor},binary:{path:args.binary,sha256:args['binary-sha256'],version:finalVersion.value,versionError:finalVersion.error},native:{path:args.native,sha256:nativeHash,version:'7.0.2'},platform:process.platform,arch:process.arch,node:process.version,scope:'Actual supplied public Rust CLI and pinned native7.0.2 via stdio; not user VSCode or beta content-mapper image qualification.',independentNativeWireCaptured:false,transport:finalFraming,untitledProfiles,results});
  fs.rmSync(root,{recursive:true,force:true});
 }
}
assert.equal(finalFraming.processError,null);assert.equal(finalFraming.cleanupError,null);
assert.equal(finalFraming.streams.client.complete,true);assert.equal(finalFraming.streams.server.complete,true);
assert.equal(finalVersion.error,null);assert(finalVersion.value.split(/\s+/).includes(args.release.replace(/^v/,'')),'binary version must match the authenticated release');assert.equal(wire.exitStatus,0);assert.equal(wire.signal,null);
assert.equal(results.length,10);assert(results.every(result=>result.passed),JSON.stringify(results));console.log(JSON.stringify({passed:10,total:10}));
