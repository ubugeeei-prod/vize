// Safety adapter around the unchanged existing 16 MiB LSP transport/parser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {LspWire,decodeFrames} from './lsp-wire.ts';

const errorText=error=>String(error);
export function makePublicWire(command,args,cwd,env){
  const wire=new LspWire(command,args,cwd,env);
  const active=()=>{
    assert.equal(wire.processError,null,'LSP transport failed: '+wire.processError);
    assert.equal(wire.child.exitCode,null,'LSP already exited');
    assert.equal(wire.child.signalCode,null,'LSP already exited by signal');
  };
  return{
    wire,
    request:async(method,params,timeout=30000)=>{
      active();
      const response=await wire.request(method,params,timeout);
      if(response.error)throw Error(JSON.stringify(response.error));
      return response.result;
    },
    notify:(method,params)=>{active();wire.notify(method,params)},
    waitFor:async predicate=>{active();return wire.waitFor(predicate)},
    finish:async()=>{
      await wire.finish();
      for(const chunks of[wire.clientChunks,wire.serverChunks])decodeFrames(Buffer.concat(chunks));
    },
  };
}

export async function savePublicWire(wire,output){
  let cleanupError=null;
  try{await wire.stop()}catch(error){cleanupError=errorText(error)}
  const framing={cleanupError,processError:wire.processError,streams:{}};
  // Persist every byte before interpreting EOF; a failed decoder cannot skip raw.
  for(const[name,chunks]of[['client',wire.clientChunks],['server',wire.serverChunks],['stderr',wire.stderrChunks]])
    fs.writeFileSync(path.join(output,name+'.bin'),Buffer.concat(chunks));
  for(const[name,chunks]of[['client',wire.clientChunks],['server',wire.serverChunks]]){
    const bytes=Buffer.concat(chunks);
    try{const decoded=decodeFrames(bytes);framing.streams[name]={complete:true,bytes:bytes.length,consumed:decoded.consumed}}
    catch(error){framing.streams[name]={complete:false,bytes:bytes.length,error:errorText(error)}}
  }
  fs.writeFileSync(path.join(output,'messages.json'),JSON.stringify(wire.messages,null,2)+'\n');
  fs.writeFileSync(path.join(output,'framing.json'),JSON.stringify(framing,null,2)+'\n');
  fs.writeFileSync(path.join(output,'process.json'),JSON.stringify({code:wire.exitStatus,signal:wire.signal,error:wire.processError,cleanupError},null,2)+'\n');
  return framing;
}

export function versionProbe(binary){
  try{return{value:execFileSync(binary,['--version'],{encoding:'utf8',timeout:10000}).trim(),error:null}}
  catch(error){return{value:null,error:errorText(error)}}
}
