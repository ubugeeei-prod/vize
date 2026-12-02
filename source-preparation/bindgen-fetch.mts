import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
const url='https://static.crates.io/crates/bindgen/bindgen-0.73.2.crate';
const expected='787ef8ef523575546b106a58213d6e6b06198a05c2f757258c68a74273670cfa';
const path='/Users/ubugeeei/.cargo/registry/cache/index.crates.io-1949cf8c6b5b557f/bindgen-0.73.2.crate';
const receipt='/tmp/vize-l3-production-perf-driver-20261203/source-preparation/bindgen-0.73.2-fetch.json';
if(existsSync(path)||existsSync(receipt))throw new Error('refuse duplicate authorized fetch');
const cap=1048576;let bytes=0;let status:number|null=null;let actual:string|null=null;let installed=false;
try{
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000)});status=response.status;
 if(status!==200||response.url!==url||response.body===null)throw new Error('exact owner HTTP response required');
 const length=response.headers.get('content-length');if(length!==null&&(!/^[0-9]+$/u.test(length)||Number(length)>cap))throw new Error('archive cap exceeded in header');
 const chunks:Uint8Array[]=[];for await(const part of response.body){if(!(part instanceof Uint8Array))throw new Error('byte stream required');bytes+=part.byteLength;if(bytes>cap)throw new Error('archive cap exceeded');chunks.push(part);}
 const data=Buffer.concat(chunks);actual=createHash('sha256').update(data).digest('hex');if(actual!==expected)throw new Error('frozen lock checksum mismatch');
 writeFileSync(path,data,{flag:'wx'});installed=true;
}finally{
 writeFileSync(receipt,JSON.stringify({schema:'vize.sourceprep.exact-registry-fetch.v1',source:'existing B/C Cargo.lock bindgen0.73.2 checksum',url,status,cap_bytes:cap,bytes,expected_sha256:expected,actual_sha256:actual,installed,cache_path:path,no_recursive_fetch:true,no_build:true},null,2)+'\n',{flag:'wx'});
}
console.log(JSON.stringify({status,bytes,actual,installed}));
