import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';
const {values}=parseArgs({options:{cli:{type:'string'},'fixture-root':{type:'string'},out:{type:'string'}}});
for(const key of ['cli','fixture-root','out'])assert.equal(typeof values[key],'string',`--${key} is required`);
const out=path.resolve(values.out),rule='vue/no-mutating-props';
fs.mkdirSync(out,{recursive:true});
const operations=new Map([
 ['ArrowBlock.vue',[["props.log.push('entry')",'props.log',true],['props.open = false','props.open',false]]],
 ['ArrowExpression.vue',[["props.log.push('entry')",'props.log',true]]],
 ['ArrowLexical.vue',[['props.open = false','props.open',false]]],
 ['ArrowOrdinary.vue',[['props.open = false','props.open',false]]],
 ['ArrowConfig.vue',[]],['ArrowForeign.vue',[]],
]);
const sources=new Map();
for(const stored of fs.readdirSync(values['fixture-root']).filter(n=>n.endsWith('.txt')).sort()){
 const name=stored.slice(0,-4),source=fs.readFileSync(path.join(values['fixture-root'],stored),'utf8');
 assert.ok(operations.has(name));sources.set(name,source);fs.writeFileSync(path.join(out,name),source);
}
assert.equal(sources.size,6);
function run(label,names,{shallowOnly=false,severity='error'}={}){
 const config=path.join(out,`${label}.config.json`);
 fs.writeFileSync(config,JSON.stringify({vue:{linter:{preset:'incremental',rules:{[rule]:severity},ruleOptions:{[rule]:{shallowOnly}}}}}));
 const expected=names.map(name=>{
  const source=sources.get(name);
  const messages=severity==='off'?[]:operations.get(name).filter(([, ,deep])=>!shallowOnly||!deep).map(([operation,target])=>{
   const start=source.indexOf(operation);assert.ok(start>=0);
   const point=offset=>{const lines=source.slice(0,offset).split('\n');return {line:lines.length,column:lines.at(-1).length+1};};
   const a=point(start),b=point(start+operation.length);
   return {ruleId:rule,ruleDocsPath:'docs/content/rules/reference/vue-no-mutating-props.md',severity:severity==='warn'?1:2,message:`[vize:${rule}] Unexpected mutation of prop '${target}' in <script>`,line:a.line,column:a.column,endLine:b.line,endColumn:b.column,help:'Use a local ref or emit an event instead of mutating props directly'};
  });
  return {file:path.join(out,name),messages,errorCount:severity==='error'?messages.length:0,warningCount:severity==='warn'?messages.length:0};
 });
 fs.writeFileSync(path.join(out,`${label}.expected.json`),JSON.stringify(expected,null,2));
 const result=spawnSync(path.resolve(values.cli),['lint','--config',config,'--format','json',...names.map(n=>path.join(out,n))],{cwd:out,encoding:'utf8',env:{...process.env,PATH:[path.dirname(process.execPath),process.env.PATH].filter(Boolean).join(path.delimiter)}});
 fs.writeFileSync(path.join(out,`${label}.stdout.json`),result.stdout??'');fs.writeFileSync(path.join(out,`${label}.stderr.txt`),result.stderr??'');
 assert.equal(result.status,expected.some(r=>r.errorCount)?1:0,`${label}: CLI exit status`);
 const actual=JSON.parse(result.stdout);
 try{assert.deepEqual(actual,expected);}catch{console.error(JSON.stringify({label,state:'failed',counts:actual.map(r=>({file:path.basename(r.file),errors:r.errorCount,warnings:r.warningCount}))}));throw Error(`${label}: complete CLI packet mismatch`);}
 console.log(JSON.stringify({label,state:'pass',files:names.length,errors:expected.reduce((n,r)=>n+r.errorCount,0),warnings:expected.reduce((n,r)=>n+r.warningCount,0)}));
}
const names=[...sources.keys()].sort();
run('default',names);
run('shallow',names,{shallowOnly:true});
run('warning',['ArrowBlock.vue'],{severity:'warn'});
run('disabled',names,{severity:'off'});
