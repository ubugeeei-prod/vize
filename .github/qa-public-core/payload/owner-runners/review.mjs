import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';
const {values}=parseArgs({options:{cli:{type:'string'},'fixture-root':{type:'string'},out:{type:'string'}}});
for(const key of ['cli','fixture-root','out'])assert.equal(typeof values[key],'string',`--${key} is required`);
const out=path.resolve(values.out);fs.mkdirSync(out,{recursive:true});
const names=['MarkedComponent.ts','Mixed.ts','OrdinaryConfig.ts','ReviewAlias.ts','ReviewApp.ts','ReviewRegistry.ts','ReviewStable.ts','SetupConfig.vue'];
const getters=new Map([
 ['Mixed.ts',['() { readCount() }']],
 ['ReviewAlias.ts',['() { actualRead() }','() { namespaceRead() }']],
 ['ReviewApp.ts',['() { rootRead() }','() { aliasedRead() }']],
 ['ReviewRegistry.ts',['() { localRead() }','() { childRead() }']],
 ['ReviewStable.ts',['() { stableRead() }']],
]);
const sources=new Map();for(const name of names){const source=fs.readFileSync(path.join(values['fixture-root'],name+'.txt'),'utf8');sources.set(name,source);fs.writeFileSync(path.join(out,name),source);}
const config=path.join(out,'lint.json');fs.writeFileSync(config,JSON.stringify({vue:{linter:{preset:'incremental',rules:{'script/return-in-computed-property':'error'}}}}));
const result=spawnSync(path.resolve(values.cli),['lint','--config',config,'--format','json',...names.map(n=>path.join(out,n))],{cwd:out,encoding:'utf8',env:{...process.env,PATH:[path.dirname(process.execPath),process.env.PATH].filter(Boolean).join(path.delimiter)}});
fs.writeFileSync(path.join(out,'stdout.json'),result.stdout??'');fs.writeFileSync(path.join(out,'stderr.txt'),result.stderr??'');assert.equal(result.status,1);
function point(source,offset){const lines=source.slice(0,offset).split('\n');return {line:lines.length,column:lines.at(-1).length+1};}
const expected=names.map(name=>{const source=sources.get(name),messages=(getters.get(name)??[]).map(getter=>{const start=source.indexOf(getter);assert.ok(start>=0);const a=point(source,start),b=point(source,start+getter.length);return {ruleId:'script/return-in-computed-property',ruleDocsPath:'docs/content/rules/reference/script-return-in-computed-property.md',severity:2,message:'[vize:script/return-in-computed-property] Expected to return a value in this computed property.',line:a.line,column:a.column,endLine:b.line,endColumn:b.column,help:'A computed getter must return the derived value. Add a return that yields a value on every path through the getter.'};});return {file:path.join(out,name),messages,errorCount:messages.length,warningCount:0};});
fs.writeFileSync(path.join(out,'expected.json'),JSON.stringify(expected,null,2));
const observed=JSON.parse(result.stdout);try{assert.deepEqual(observed,expected);console.log(JSON.stringify({state:'pass',files:names.length,errors:expected.reduce((n,r)=>n+r.errorCount,0)}));}catch{console.error(JSON.stringify({state:'failed',counts:observed.map(r=>({file:path.basename(r.file),errors:r.errorCount,warnings:r.warningCount}))}));process.exitCode=1;}
