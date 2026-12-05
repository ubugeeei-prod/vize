// Run only against an already qualified host and its exact existing upstream checkout.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const [checkout,binary,output]=process.argv.slice(2);
assert(checkout&&binary&&output,'usage: node make-libraries-receipt.mjs UPSTREAM_CHECKOUT QUALIFIED_BINARY OUTPUT');
const upstream='d6c4afddb2c55f4a9dea7b59293a99a8fdea1799';
const nativeSha256='77dd575e73107c00cc95cbccc3764ab7210089b5634f75e219b61632bd5d230b';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...args)=>execFileSync('git',['-C',checkout,...args],{encoding:'utf8'}).trim();
assert.equal(git('rev-parse','HEAD'),upstream);
assert.equal(git('status','--porcelain','--untracked-files=no'),'','upstream checkout must be clean');
assert.equal(hash(fs.readFileSync(binary)),nativeSha256);
const original=path.join(checkout,'tsc/internal/bundled/libs');
const names=fs.readdirSync(original).filter(file=>file.endsWith('.d.ts')).sort();
const tracked=git('ls-files','-z','--','tsc/internal/bundled/libs/*.d.ts').split('\0').filter(Boolean).map(file=>path.basename(file)).sort();
assert.deepEqual(names,tracked,'library set must be the exact tracked upstream set');
const files=names.map(file=>{
  assert.match(file,/^lib[a-zA-Z0-9_.-]*\.d\.ts$/);
  const expected=fs.readFileSync(path.join(original,file));
  const actual=fs.readFileSync(path.join(path.dirname(binary),file));
  assert.deepEqual(actual,expected,file+' must match the exact upstream bundled library');
  return{file,sha256:hash(actual)};
});
assert(files.length>0);
fs.writeFileSync(output,JSON.stringify({schema:'vize.qualified-go-libraries.v1',upstream,nativeSha256,files},null,2)+'\n');
console.log(JSON.stringify({output,sha256:hash(fs.readFileSync(output)),libraries:files.length}));
