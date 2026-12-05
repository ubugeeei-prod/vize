import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';
const {values}=parseArgs({options:{cli:{type:'string'},'fixture-root':{type:'string'},out:{type:'string'},'shadow-root':{type:'string'}}});
for(const name of ['cli','fixture-root','out'])assert.equal(typeof values[name],'string',`--${name} is required`);
const out=path.resolve(values.out),rule='vue/no-mutating-props';
fs.mkdirSync(out,{recursive:true});
const sources=new Map();
const shadow=values['shadow-root']??path.join(path.dirname(values['fixture-root']),'shadowed-object-assign');
assert.ok(fs.existsSync(shadow),'the containing-source scope fixtures are required');
for(const root of [values['fixture-root'],shadow])for(const stored of fs.readdirSync(root).filter(f=>f.endsWith('.txt')).sort()){
 const name=stored.slice(0,-4),source=fs.readFileSync(path.join(root,stored),'utf8');assert.ok(!sources.has(name),'unique source filenames');
 sources.set(name,source);fs.writeFileSync(path.join(out,name),source);
}
const sfcLocal="<script>import { defineComponent } from 'vue'; export default defineComponent({ props: { open: Boolean }, setup({ ...local }) { local.open = false; return null } })</script>";
const sfcTrue="<script>import { defineComponent } from 'vue'; export default defineComponent({ props: { open: Boolean }, setup(props) { props.open = false; return null } })</script>";
for(const [name,source] of [['SfcLocalCopies.vue',sfcLocal],['SfcTrue.vue',sfcTrue]]){sources.set(name,source);fs.writeFileSync(path.join(out,name),source);}
const operations=new Map();
for(const name of ['SetupMutation.tsx','PlainModule.ts','NamedComponent.tsx','EscapedImport.tsx','Namespace.tsx','QuotedNamespace.tsx'])operations.set(name,[['props.open = false','props.open',false]]);
operations.set('ArrayMutation.ts',[["props.log.push('entry')",'props.log',true]]);
for(const name of ['ReviewNested.tsx','ReviewConst.tsx','ReviewWrapped.tsx','ReviewTyped.tsx'])operations.set(name,[['props.open = false','props.open',false]]);
operations.set('ReviewSfcWrapped.vue',[['p.open = false','p.open',false]]);
operations.set('ReviewObject.vue',[
 ['Object.assign(this.state, { count: 1 })','state',true],
 ['Object.assign(this.state, { count: 2 })','state',true],
 ['this.state = { count: 4 }','state',false],
]);
for(const name of ['Ambient.vue','Erased.vue'])operations.set(name,[['Object.assign(props, { open: false })','props',false]]);
operations.set('Scoped.vue',[
 ['Object.assign(props, { open: false })','props',false],
 ['Object["assign"](props.state, { ready: false })','props.state',true],
 ['props.state.ready = false','props.state.ready',true],
 ["props.items.push('entry')",'props.items',true],
]);
operations.set('Shallow.tsx',[['props.state.count++','props.state.count',true],['props.open = false','props.open',false]]);
operations.set('DestructuredDeep.tsx',[['state.count++','state.count',true]]);
operations.set('RestDeep.tsx',[['local.state.count++','local.state.count',true],['(local as any).state.count++','(local as any).state.count',true]]);
operations.set('SfcTrue.vue',[['props.open = false','props.open',false]]);
function point(source,offset){const lines=source.slice(0,offset).split('\n');return {line:lines.length,column:lines.at(-1).length+1};}
function message(name,[operation,target]){
 const source=sources.get(name),start=source.indexOf(operation);assert.ok(start>=0);
 const a=point(source,start),b=point(source,start+operation.length);
 return {ruleId:rule,ruleDocsPath:'docs/content/rules/reference/vue-no-mutating-props.md',severity:2,message:`[vize:${rule}] Unexpected mutation of prop '${target}'${name.endsWith('.vue')?(/<script\b[^>]*\bsetup\b/.test(source)?' in <script setup>':' in <script>'):''}`,line:a.line,column:a.column,endLine:b.line,endColumn:b.column,help:'Use a local ref or emit an event instead of mutating props directly'};
}
function run(label,names,{shallowOnly=false,severity='error'}={}){
 const config=path.join(out,`${label}.config.json`);
 fs.writeFileSync(config,JSON.stringify({vue:{linter:{preset:'incremental',rules:{[rule]:severity},ruleOptions:{[rule]:{shallowOnly}}}}}));
 const result=spawnSync(path.resolve(values.cli),['lint','--config',config,'--format','json',...names.map(n=>path.join(out,n))],{cwd:out,encoding:'utf8',env:{...process.env,PATH:[path.dirname(process.execPath),process.env.PATH].filter(Boolean).join(path.delimiter)}});
 fs.writeFileSync(path.join(out,`${label}.stdout.json`),result.stdout??'');fs.writeFileSync(path.join(out,`${label}.stderr.txt`),result.stderr??'');
 const expected=names.map(name=>{
  const messages=severity==='off'?[]:(operations.get(name)??[]).filter(([, ,deep])=>!shallowOnly||!deep).map(op=>({...message(name,op),severity:severity==='warn'?1:2}));
  return {file:path.join(out,name),messages,errorCount:severity==='error'?messages.length:0,warningCount:severity==='warn'?messages.length:0};
 });
 fs.writeFileSync(path.join(out,`${label}.expected.json`),JSON.stringify(expected,null,2));
 assert.equal(result.status,expected.some(r=>r.errorCount)?1:0,`${label}: CLI exit status`);
 const actual=JSON.parse(result.stdout);
 try{assert.deepEqual(actual,expected);}catch{console.error(JSON.stringify({label,state:'failed',counts:actual.map(r=>({file:path.basename(r.file),errors:r.errorCount,warnings:r.warningCount}))}));throw Error(`${label}: complete CLI packet mismatch`);}
 console.log(JSON.stringify({label,state:'pass',files:names.length,errors:expected.reduce((n,r)=>n+r.errorCount,0),warnings:expected.reduce((n,r)=>n+r.warningCount,0)}));
}
assert.equal(sources.size,35,'all containing-source regression/control files');
run('default',[...sources.keys()].sort());
run('shallow',['Ambient.vue','DestructuredDeep.tsx','Erased.vue','RestDeep.tsx','ReviewObject.vue','Scoped.vue','Shallow.tsx'],{shallowOnly:true});
run('warning',['SetupMutation.tsx'],{severity:'warn'});
run('disabled',['SetupMutation.tsx'],{severity:'off'});
