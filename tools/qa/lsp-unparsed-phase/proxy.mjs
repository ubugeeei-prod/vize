#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';

const real=process.env.QA_NATIVE_REAL,root=process.env.QA_NATIVE_WIRE;
if(!real||!root)throw Error('explicit real native host and wire directory required');
const dir=path.join(root,String(process.pid));
fs.mkdirSync(dir,{recursive:true});
fs.writeFileSync(path.join(dir,'process.json'),JSON.stringify({
  parentPid:process.ppid,pid:process.pid,real,args:process.argv.slice(2),
  sha256:createHash('sha256').update(fs.readFileSync(real)).digest('hex'),
}));
const child=spawn(real,process.argv.slice(2),{stdio:['pipe','pipe','pipe']});
for(const [stream,name,forward] of [
  [process.stdin,'stdin.bin',child.stdin],
  [child.stdout,'stdout.bin',process.stdout],
  [child.stderr,'stderr.bin',process.stderr],
]){
  const saved=fs.createWriteStream(path.join(dir,name));
  stream.on('data',chunk=>{saved.write(chunk);forward.write(chunk);});
  stream.on('end',()=>{saved.end();if(name==='stdin.bin')forward.end();});
}
child.stdin.on('error',()=>{});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>child.kill(signal));
child.on('error',error=>{
  fs.writeFileSync(path.join(dir,'error.json'),JSON.stringify({message:error.message}));
  process.exitCode=127;
});
child.on('exit',(code,signal)=>{
  fs.writeFileSync(path.join(dir,'exit.json'),JSON.stringify({code,signal}));
  process.exitCode=code??1;
  process.stdin.destroy();
});
