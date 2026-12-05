import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, {createRequire} from 'node:module';
import {createHash} from 'node:crypto';

const [extensionDirectory,typescriptFile,...flags]=process.argv.slice(2);
assert(extensionDirectory&&typescriptFile,'Pass extracted extension directory and existing typescript.js');
const require=createRequire(import.meta.url);
const ts=require(path.resolve(typescriptFile));
const plugin=path.resolve(extensionDirectory,'node_modules/@vizejs/typescript-vue-plugin');
const hostFile=path.join(plugin,'virtual-modules.cjs');
const navigationFile=path.join(plugin,'import-resolution.cjs');
const sha256=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
// The public JS resolver is the changed product. This controlled producer keeps
// native compilation and platform-image qualification outside that observation.
const engine={native:{generateVueLanguageCode(){return JSON.stringify({text:'export default 1;\n',extension:'.tsx',mappings:[],diagnostics:[]});}},toUtf16LanguageProjection(_source,value){return JSON.parse(value);}};
const hostModule=new Module(hostFile);
hostModule.filename=hostFile;
hostModule.paths=Module._nodeModulePaths(path.dirname(hostFile));
const publicRequire=createRequire(hostFile);
hostModule.require=name=>name==='./provider.cjs'?{loadNative:()=>engine}:publicRequire(name);
hostModule._compile(fs.readFileSync(hostFile,'utf8'),hostFile);
const {installVueVirtualModules}=hostModule.exports;
const {resolveVueImportDefinition}=require(navigationFile);
const project=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'vize-public-conditions-')));
const rows=[];
let service,support;
try{
  const files={'src/esm/package.json':JSON.stringify({type:'module'}),'src/cjs/package.json':JSON.stringify({type:'commonjs'}),'src/Local.vue':'<template />\n','src/Local.art':'<template />\n','src/Dotted.d.vue':'<template />\n','src/Declared.vue':'<template />\n','src/Declared.d.vue.ts':'declare const declared: string; export default declared;\n'};
  const cases=[];
  for(const [condition,extension,component] of [['import','mts','Import.vue'],['require','cts','Require.vue']]){
    const name=condition+'-only';
    files[`node_modules/${name}/package.json`]=JSON.stringify({name,exports:{'.':{[condition]:`./index.${extension}`}}});
    files[`node_modules/${name}/index.${extension}`]=`export {default} from './${component}';\n`;
    files[`node_modules/${name}/${component}`]='<template />\n';
    for(const [profile,mode] of [['mts','import'],['cts','require'],['esm','import'],['cjs','require']]){
      const entry=profile==='mts'||profile==='cts'?`src/${name}.${profile}`:`src/${profile}/${name}.ts`;
      files[entry]=`import Selected from '${name}';\nSelected;\n`;
      cases.push({name,entry,allowed:condition===mode,target:`node_modules/${name}/${component}`});
    }
  }
  for(const [name,specifier,target] of [['relative','./Local.vue','src/Local.vue'],['alias','@/Local.vue','src/Local.vue'],['art','./Local.art','src/Local.art'],['dotted','./Dotted.d.vue','src/Dotted.d.vue']]){
    const entry=`src/${name}.mts`;
    files[entry]=`import Selected from '${specifier}';\nSelected;\n`;
    cases.push({name:specifier,entry,allowed:true,target});
  }
  for(const [name,source] of Object.entries(files)){const file=path.join(project,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,source);}
  const abs=name=>path.join(project,name);
  const options={noLib:true,strict:true,types:[],module:ts.ModuleKind.NodeNext,moduleResolution:ts.ModuleResolutionKind.NodeNext,baseUrl:project,paths:{'@/*':['src/*']}};
  const host={...ts.sys,useCaseSensitiveFileNames:()=>ts.sys.useCaseSensitiveFileNames,getCompilationSettings:()=>options,getCurrentDirectory:()=>project,getDefaultLibFileName:()=>'/lib.d.ts',getScriptFileNames:()=>cases.map(c=>abs(c.entry)),getProjectVersion:()=>'1',getScriptVersion:()=>'1',getScriptSnapshot(file){const source=ts.sys.readFile(file);return source===undefined?undefined:ts.ScriptSnapshot.fromString(source);}};
  support=installVueVirtualModules(ts,{languageServiceHost:host,serverHost:ts.sys,project:{updateGraph(){}}});
  assert(support,'public JS host must install with the controlled producer');
  service=ts.createLanguageService(host);
  for(const item of cases){
    const {name,entry,allowed,target}=item;
    const row={entry,name,allowed};
    try{
      support.ensure(abs(entry));
      const diagnostics=service.getSemanticDiagnostics(abs(entry)).map(d=>({code:d.code,start:d.start,length:d.length,message:ts.flattenDiagnosticMessageText(d.messageText,'\n')}));
      const navigation=['Selected;',name].map(marker=>{
        const result=resolveVueImportDefinition(ts,{virtual:support},abs(entry),files[entry].lastIndexOf(marker)+1,service);
        return result?path.relative(project,result.definition.fileName).split(path.sep).join('/'):null;
      });
      row.actual={diagnostics,navigation};
      row.expected={diagnostics:allowed?[]:[{code:2307,start:files[entry].indexOf(`'${name}'`),length:name.length+2,message:`Cannot find module '${name}' or its corresponding type declarations.`}],navigation:allowed?[target,target]:[null,null]};
      assert.deepEqual(row.actual,row.expected);
      row.passed=true;
    }catch(error){row.passed=false;row.error=error.message;}
    rows.push(row);
  }
  const declared=support.resolve('./Declared.vue',abs('src/relative.mts'),undefined,ts.ModuleKind.ESNext)?.resolvedFileName;
  rows.push({entry:'real declaration priority',passed:declared===abs('src/Declared.d.vue.ts'),actual:declared&&path.relative(project,declared),expected:'src/Declared.d.vue.ts'});
}finally{service?.dispose();support?.dispose();fs.rmSync(project,{recursive:true,force:true});}
const report={schema:'vize.qa.public-editor-conditional-resolution',version:1,checkedAt:new Date().toISOString(),authority:flags.includes('--local-control')?'local source control':'caller-supplied published extension',typescript:{file:path.resolve(typescriptFile),version:ts.version},producerBoundary:'controlled projection; native image and project config qualification excluded',consumed:{host:{file:hostFile,sha256:sha256(hostFile)},navigation:{file:navigationFile,sha256:sha256(navigationFile)}},summary:{passed:rows.filter(r=>r.passed).length,failed:rows.filter(r=>!r.passed).length},rows};
console.log(JSON.stringify(report,null,2));
if(!flags.includes('--observe')&&report.summary.failed)process.exitCode=1;
