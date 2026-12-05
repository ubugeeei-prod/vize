import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {captureSpawn as spawnSync, observePacket} from '../capture-child.mjs';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{cli:{type:'string'},'fixture-root':{type:'string'},out:{type:'string'}}});
for(const key of ['cli','fixture-root','out'])assert.equal(typeof values[key],'string',`--${key} is required`);
const output=path.resolve(values.out),fixtures=path.resolve(values['fixture-root']),cli=path.resolve(values.cli);
fs.mkdirSync(output,{recursive:true});
const bad=new Set(['CjsDirect.cjs','CjsDestructureAlias.cjs','CjsMemberAlias.cjs','CjsFactoryAlias.cjs','CjsNamespace.cjs','CjsNamespaceAlias.cjs','CjsUnrelatedRequire.cjs','EsmDirect.mjs','EsmFactoryAlias.mjs','EsmNamespaceAlias.mjs','EsmAliasChain.mjs','EsmNamespaceEscape.mjs','CjsResolve.cjs','CjsTypeOnlyRequire.ts','CjsWrappedNamespace.ts']);
const names=fs.readdirSync(fixtures).filter(name=>/\.(?:cjs|mjs|ts)\.txt$/.test(name)).sort();
assert.equal(names.length,26);
const config=path.join(output,'lint.json');
fs.writeFileSync(config,JSON.stringify({vue:{linter:{preset:'incremental',rules:{'script/return-in-computed-property':'error'}}}}));
const results=[];
for(const filename of names){
 const name=filename.replace(/\.txt$/,''),source=fs.readFileSync(path.join(fixtures,filename),'utf8'),file=path.join(output,name);
 fs.writeFileSync(file,source);
 const run=spawnSync(cli,['lint','--config',config,'--format','json',file],{cwd:output,encoding:'utf8',env:{...process.env,PATH:[path.dirname(process.execPath),process.env.PATH].filter(Boolean).join(path.delimiter)}});
 fs.writeFileSync(path.join(output,name+'.stdout.json'),run.stdout??'');
 fs.writeFileSync(path.join(output,name+'.stderr.txt'),run.stderr??'');
 const messages=[];
 if(bad.has(name)){
  const getter='() { readCount() }',start=source.indexOf(getter);assert(start>=0);
  const point=offset=>{const lines=source.slice(0,offset).split('\n');return{line:lines.length,column:lines.at(-1).length+1};};
  const a=point(start),b=point(start+getter.length);
  messages.push({ruleId:'script/return-in-computed-property',ruleDocsPath:'docs/content/rules/reference/script-return-in-computed-property.md',severity:2,message:'[vize:script/return-in-computed-property] Expected to return a value in this computed property.',line:a.line,column:a.column,endLine:b.line,endColumn:b.column,help:'A computed getter must return the derived value. Add a return that yields a value on every path through the getter.'});
 }
 const expected=[{file,messages,errorCount:messages.length,warningCount:0}];
 observePacket(name,run,expected);
 fs.writeFileSync(path.join(output,name+'.expected.json'),JSON.stringify(expected,null,2)+'\n');
 let observed,pass=false,error;
 try{observed=JSON.parse(run.stdout);assert.equal(run.status,messages.length?1:0);assert.deepEqual(observed,expected);pass=true;}catch(cause){error=String(cause.message).slice(0,300);}
 results.push({name,pass,status:run.status,signal:run.signal,expectedErrors:messages.length,actualErrors:observed?.[0]?.errorCount??null,error});
}
fs.writeFileSync(path.join(output,'summary.json'),JSON.stringify({cases:results.length,passed:results.filter(row=>row.pass).length,failed:results.filter(row=>!row.pass).length,results},null,2)+'\n');
console.log(JSON.stringify({cases:results.length,passed:results.filter(row=>row.pass).length,failed:results.filter(row=>!row.pass).map(row=>({name:row.name,status:row.status,expected:row.expectedErrors,actual:row.actualErrors}))}));
// Comparison mismatches are raw observations, never accepted known-red classifications.
