#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';

const real=process.env.QA_NATIVE_REAL,root=process.env.QA_NATIVE_WIRE;
if(!real||!root)throw Error('explicit real native host and wire directory required');
const directory=path.join(root,String(process.pid));
fs.mkdirSync(directory,{recursive:true});
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const parentExe=fs.readlinkSync(`/proc/${process.ppid}/exe`);
fs.writeFileSync(path.join(directory,'process.json'),JSON.stringify({
  parentPid:process.ppid,pid:process.pid,parentExe,parentSha256:sha(parentExe),
  real,args:process.argv.slice(2),sha256:sha(real),
}));
const child=spawn(real,process.argv.slice(2),{stdio:['pipe','pipe','pipe']});
for(const [stream,name,forward] of [
  [process.stdin,'stdin.bin',child.stdin],
  [child.stdout,'stdout.bin',process.stdout],
  [child.stderr,'stderr.bin',process.stderr],
]) {
  const saved=path.join(directory,name);
  fs.writeFileSync(saved,Buffer.alloc(0));
  stream.on('data',chunk=>{fs.appendFileSync(saved,chunk);forward.write(chunk);});
  stream.on('end',()=>{if(name==='stdin.bin')forward.end();});
}
child.stdin.on('error',()=>{});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>child.kill(signal));
child.on('error',error=>{
  fs.writeFileSync(path.join(directory,'error.json'),JSON.stringify({message:error.message}));
  process.exitCode=127;
});
child.on('close',(code,signal)=>{
  fs.writeFileSync(path.join(directory,'exit.json'),JSON.stringify({code,signal}));
  process.exitCode=code??1;process.stdin.destroy();
});
