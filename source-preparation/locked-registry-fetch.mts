import {copyFileSync,existsSync,readFileSync,writeFileSync,mkdirSync,unlinkSync,symlinkSync,realpathSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
const driver='/tmp/vize-l3-production-perf-driver-20261203',stage='/tmp/l3-owner-build',out=driver+'/source-preparation/metadata-instruction-batch';
if(existsSync(out))throw new Error('refuse reused source-preparation batch');mkdirSync(out);
const cap={archives:20,compressed:10*1024*1024,extracted:50*1024*1024};let archives=1,compressed=250999,extracted=gunzipSync(readFileSync('/Users/ubugeeei/.cargo/registry/cache/index.crates.io-1949cf8c6b5b557f/bindgen-0.73.2.crate')).byteLength;
const digest=(bytes:Uint8Array):string=>createHash('sha256').update(bytes).digest('hex');
const lockPaths=[driver+'/Cargo.baseline.lock',driver+'/Cargo.candidate.lock'];
const lockBytes=lockPaths.map(path=>readFileSync(path));const lockHashes=lockBytes.map(digest);
function frozen(name:string,version:string):string{
 const found=lockBytes.map(bytes=>bytes.toString('utf8').split('[[package]]\n').slice(1).filter(row=>row.match(/^name = "([^"\n]+)"/mu)?.[1]===name&&row.match(/^version = "([^"\n]+)"/mu)?.[1]===version));
 if(found.some(rows=>rows.length!==1))throw new Error('ambiguous/absent frozen package');
 const hashes=found.map(rows=>{const row=rows[0];if(row===undefined||!row.includes('source = "registry+https://github.com/rust-lang/crates.io-index"'))throw new Error('nonregistry source');const hash=row.match(/^checksum = "([0-9a-f]{64})"/mu)?.[1];if(hash===undefined)throw new Error('missing frozen checksum');return hash;});
 const hash=hashes[0];if(hash===undefined||hashes.some(value=>value!==hash))throw new Error('B/C package checksum differs');return hash;
}
function verifyLocks():void{for(let i=0;i<lockPaths.length;i++){const path=lockPaths[i];if(path===undefined||digest(readFileSync(path))!==lockHashes[i])throw new Error('frozen external lock changed');}}
async function fetchExact(name:string,version:string):Promise<void>{
 if(!/^[A-Za-z0-9_-]+$/u.test(name)||!/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/u.test(version))throw new Error('unsafe exact missing package');
 const expected=frozen(name,version),url=`https://static.crates.io/crates/${name}/${name}-${version}.crate`,cache=`/Users/ubugeeei/.cargo/registry/cache/index.crates.io-1949cf8c6b5b557f/${name}-${version}.crate`;
 if(existsSync(cache)||archives>=cap.archives)throw new Error('duplicate archive or batch archive cap');
 let status:number|null=null,bytes=0,actual:string|null=null,uncompressed=0,installed=false;
 try{
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000)});status=response.status;
  if(status!==200||response.url!==url||response.body===null)throw new Error('exact registry HTTP response required');
  const length=response.headers.get('content-length');if(length!==null&&(!/^[0-9]+$/u.test(length)||Number(length)>cap.compressed-compressed))throw new Error('compressed batch cap header');
  const chunks:Uint8Array[]=[];for await(const part of response.body){if(!(part instanceof Uint8Array))throw new Error('archive byte stream required');bytes+=part.byteLength;if(bytes+compressed>cap.compressed)throw new Error('compressed batch cap');chunks.push(part);}
  const data=Buffer.concat(chunks);actual=digest(data);if(actual!==expected)throw new Error('frozen lock checksum mismatch');
  // Full gzip output includes tar headers/padding, hence bounds extracted file
  // bytes conservatively. Cargo alone performs its normal safe cache unpack.
  uncompressed=gunzipSync(data,{maxOutputLength:cap.extracted-extracted}).byteLength;
  if(uncompressed+extracted>cap.extracted)throw new Error('uncompressed batch cap');
  writeFileSync(cache,data,{flag:'wx'});installed=true;archives++;compressed+=bytes;extracted+=uncompressed;
 }finally{
  writeFileSync(`${out}/archive-${name}-${version}.json`,JSON.stringify({schema:'vize.sourceprep.locked-missing-archive.v1',name,version,url,status,bytes,expected_sha256:expected,actual_sha256:actual,uncompressed_tar_bytes:uncompressed,installed,cache_path:cache,batch:{archives,compressed_bytes:compressed,uncompressed_tar_bytes:extracted,caps:cap},no_build:true,no_network_resolution:true},null,2)+'\n',{flag:'wx'});
 }
 console.log(JSON.stringify({fetch:name+'@'+version,bytes,uncompressed,archives}));
}
const refs=[{side:'B',variant:'baseline',source:'/tmp/vize-l3-production-perf-baseline-20261203',revision:'629c8e3d20d6f05a47d3c4cb882a39546f8ba95f'},{side:'C',variant:'candidate',source:'/tmp/vize-l3-static-production-20261203',revision:'5452bc76eb980a1c5ac56c2b1bd1979f071b3a1e'}];
for(const ref of refs){
 verifyLocks();unlinkSync(stage+'/source');symlinkSync(ref.source,stage+'/source','dir');copyFileSync(driver+`/Cargo.${ref.variant}.toml`,stage+'/package/Cargo.toml');copyFileSync(driver+`/Cargo.${ref.variant}.lock`,stage+'/package/Cargo.lock');
 for(const packet of ['D','S','Q']){
  const features=[packet==='D'?'direct':packet==='S'?'shipping':'queries',ref.variant+'-api'];if(packet==='Q'&&ref.side==='C')features.push('query-reference');features.push('davinci_harness/instruction-counts');
  const args=['metadata','--locked','--offline','--format-version','1','--filter-platform','x86_64-unknown-linux-gnu','--manifest-path',stage+'/package/Cargo.toml','--no-default-features','--features',features.join(',')];
  let attempt=0;
  for(;;){
   attempt++;verifyLocks();const stem=`${out}/${packet}-${ref.side}-instruction-attempt${attempt}`;
   const r=spawnSync('/Users/ubugeeei/.cargo/bin/cargo',args,{cwd:ref.source,encoding:'utf8',timeout:60000,maxBuffer:32*1024*1024});
   const stdout=r.stdout??'',stderr=r.stderr??'';writeFileSync(stem+'.stdout.json',stdout,{flag:'wx'});writeFileSync(stem+'.stderr.log',stderr,{flag:'wx'});writeFileSync(stem+'.status.json',JSON.stringify({argv:['/Users/ubugeeei/.cargo/bin/cargo',...args],cwd:ref.source,status:r.status,signal:r.signal,error:r.error?String(r.error):null,source_realpath:realpathSync(stage+'/source')},null,2)+'\n',{flag:'wx'});
   if(r.error||r.signal)throw new Error('offline metadata host failure retained');
   if(r.status===0){
    const value:unknown=JSON.parse(stdout);if(typeof value!=='object'||value===null||!('resolve'in value))throw new Error('metadata object');const resolve=value.resolve;
    if(typeof resolve!=='object'||resolve===null||!('root'in resolve)||!('nodes'in resolve)||!Array.isArray(resolve.nodes))throw new Error('metadata root/nodes');
    const root=resolve.nodes.find((node:unknown)=>typeof node==='object'&&node!==null&&'id'in node&&node.id===resolve.root);
    if(typeof root!=='object'||root===null||!('features'in root)||!Array.isArray(root.features)||!root.features.every((feature:unknown)=>typeof feature==='string'))throw new Error('metadata root features');
    verifyLocks();if(digest(readFileSync(stage+'/package/Cargo.lock'))!==digest(readFileSync(driver+`/Cargo.${ref.variant}.lock`)))throw new Error('locked staged lock mutated');
    writeFileSync(`${out}/${packet}-${ref.side}-instruction.preparation.json`,JSON.stringify({kind:'source-preparation-only-no-rust-build',side:ref.side,revision:ref.revision,packet,instrumented:true,features,artifact_features:root.features,source_realpath:realpathSync(ref.source),package_realpath:realpathSync(stage+'/package'),cargo_home:realpathSync('/Users/ubugeeei/.cargo'),metadata_sha256:digest(Buffer.from(stdout)),metadata_path:stem+'.stdout.json',stderr_path:stem+'.stderr.log',status_path:stem+'.status.json',lock_sha256:digest(readFileSync(stage+'/package/Cargo.lock'))},null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({resolved:packet+'-'+ref.side+'-instruction',attempt,bytes:Buffer.byteLength(stdout)}));break;
   }
   const missing=[...stderr.matchAll(/error: failed to download `([A-Za-z0-9_-]+) v([^`\n]+)`/gu)];const hit=missing[0];
   if(r.status!==101||missing.length!==1||hit===undefined||hit[1]===undefined||hit[2]===undefined||!stderr.includes('attempting to make an HTTP request, but --offline was specified'))throw new Error('not one exact offline missing package');
   await fetchExact(hit[1],hit[2]);
  }
 }
}
verifyLocks();writeFileSync(out+'/batch-complete.json',JSON.stringify({schema:'vize.sourceprep.locked-metadata-batch.v1',archives,compressed_bytes:compressed,uncompressed_tar_bytes:extracted,caps:cap,source_only:true,no_build:true,no_measurement:true,lock_sha256:lockHashes},null,2)+'\n',{flag:'wx'});
