import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {makePublicWire,savePublicWire,versionProbe} from './transport.mjs';
import {decodeFrames} from './lsp-wire.ts';
const directory=path.dirname(fileURLToPath(import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('the proven strict parser and type sidecar remain byte-identical',()=>{
  assert.equal(sha(fs.readFileSync(path.join(directory,'lsp-wire.ts'))),'88934c62469259e8acac42ce188a4b1fdb4903cf0321e45f769dbd22493d5bd5');
  assert.equal(sha(fs.readFileSync(path.join(directory,'lsp-types.ts'))),'1059b02d1abafdca2600e561b23dc2e15cf2a3130f258ba223b930753f4798fa');
});
async function withPeer(role,body){
  const output=fs.mkdtempSync(path.join(os.tmpdir(),'completion-transport-test-'));
  const transport=role==='missing'?makePublicWire(path.join(output,'absent'),[],output):
    makePublicWire(process.execPath,[path.join(directory,'fake-peer.cjs'),role],output);
  try{await body(transport,output)}finally{await savePublicWire(transport.wire,output);fs.rmSync(output,{recursive:true,force:true})}
}
test('valid Unicode frames and clean shutdown keep complete raw evidence',()=>withPeer('normal',async(t,output)=>{
  assert.deepEqual(await t.request('initialize',{},1000),{text:'雪🧭'});await t.finish();
  const framing=await savePublicWire(t.wire,output);assert.equal(framing.processError,null);
  assert.equal(framing.streams.client.complete,true);assert.equal(framing.streams.server.complete,true);
  assert.equal(decodeFrames(fs.readFileSync(path.join(output,'server.bin'))).messages.length,2);
}));
for(const role of['malformed','invalid-utf8'])test(role+' rejects pending requests and still persists original bytes',()=>withPeer(role,async(t,output)=>{
  await assert.rejects(t.request('initialize',{},1000));
  const framing=await savePublicWire(t.wire,output);
  assert(t.wire.processError);assert.equal(framing.streams.server.complete,false);
  assert(fs.readFileSync(path.join(output,'server.bin')).length>0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(output,'process.json'))).error,t.wire.processError);
}));
for(const role of['truncated-header','truncated-body'])test(role+' refuses EOF after a successful shutdown reply and retains the tail',()=>withPeer(role,async(t,output)=>{
  await t.request('initialize',{},1000);await assert.rejects(t.finish(),/truncated LSP frame/);
  const framing=await savePublicWire(t.wire,output);assert.equal(t.wire.exitStatus,0);
  assert.equal(framing.streams.server.complete,false);assert(fs.readFileSync(path.join(output,'server.bin')).length>0);
}));
test('spawn failure rejects the request without an unhandled event and saves the process error',()=>withPeer('missing',async(t,output)=>{
  await assert.rejects(t.request('initialize',{},1000),/ENOENT/);
  const framing=await savePublicWire(t.wire,output);assert.match(framing.processError,/ENOENT/);
  assert.equal(fs.readFileSync(path.join(output,'server.bin')).length,0);
}));
test('a peer that answers shutdown but never exits hits the original bounded cleanup deadline',()=>withPeer('stuck',async(t,output)=>{
  await t.request('initialize',{},1000);const started=Date.now();
  await assert.rejects(t.finish(),/cleanup deadline/);assert(Date.now()-started<8000);
  await savePublicWire(t.wire,output);assert.equal(t.wire.signal,'SIGKILL');
  assert(fs.readFileSync(path.join(output,'client.bin')).includes(Buffer.from('shutdown')));
}));
test('failed final version capture is data rather than an exception from finally',()=>{
  const result=versionProbe(path.join(os.tmpdir(),'absent-completion-version-probe'));
  assert.equal(result.value,null);assert.match(result.error,/ENOENT/);
});
