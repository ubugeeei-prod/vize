import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
const root = fs.realpathSync(process.cwd());
const source = "92bfa036e7f31feb38c7c88bb279bca6899c8e59";
const prHead = "de05a537c9138dac013637774039a5615fbb206f";
const self = "tests/tooling/support/ecosystem-current-observation.mjs";
const output = process.env.ECOSYSTEM_CAPTURE_DIR;
fs.mkdirSync(output,{recursive:true});
const git = (...args)=>execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();
const sha = (value)=>createHash("sha256").update(value).digest("hex");
const save = (name,data)=>fs.writeFileSync(path.join(output,name),JSON.stringify(data,null,2)+"\n");
const target="tests/snapshots/check/ecosystem-products.ts";
if(process.argv.includes("--verify-source")){
 const changed=git("diff","--name-only",source,"HEAD").split("\n").filter(Boolean).sort();assert.deepEqual(changed,[".github/workflows/06-native-smoke.yml",self].sort());
 const files=[target,"tests/_helpers/ecosystem-current-packet.ts","tests/_helpers/ecosystem-producer-qualification.ts","tests/_fixtures/ecosystem-current-packet-463bb/manifest.json","tests/_fixtures/ecosystem-current-packet-463bb/current-complete.snap","tests/snapshots/check/__snapshots__/ecosystem-products-check.snap"];
 const images=files.map(file=>{const expected=execFileSync("git",["show",`${source}:${file}`],{cwd:root,maxBuffer:8*1024*1024});const actual=fs.readFileSync(file);assert.deepEqual(actual,expected,file);return {file,bytes:actual.length,sha256:sha(actual)};});
 const profile=JSON.parse(fs.readFileSync("tests/_fixtures/ecosystem-current-packet-463bb/manifest.json","utf8"));for(const cause of profile.causes){const bytes=execFileSync("git",["show",`${source}:${cause.originalPath}`],{cwd:root});assert.equal(sha(bytes),cause.sha256);}
 save("source-binding.json",{source,prHead,observer:git("rev-parse","HEAD"),changed,files:images,semanticProductSourceChanges:false,originalCurrentModuleAndDefaultProducerQualifierUnchanged:true});console.log(JSON.stringify({source,prHead,verified:images.length,changed}));process.exit(0);
}
const receipt=JSON.parse(fs.readFileSync(`${process.env.VIZE_TEST_BIN}.differential-build.json`,"utf8"));assert.equal(receipt.sourceRevision,git("rev-parse","HEAD"));assert.equal(receipt.recipe,"cargo build --profile ci -p vize --features legacy");
const contextBase=path.join(root,"target/differential/ecosystem-current-packet");const before=new Set(fs.existsSync(contextBase)?fs.readdirSync(contextBase):[]);
const argv=["--test","--test-concurrency=1","--test-reporter=tap",target];const result=spawnSync(process.execPath,argv,{cwd:root,env:{...process.env,LANG:"C",LC_ALL:"C"},encoding:"utf8",maxBuffer:32*1024*1024});
fs.writeFileSync(path.join(output,"original-ecosystem.tap.txt"),result.stdout??"");fs.writeFileSync(path.join(output,"original-ecosystem.stderr.txt"),result.stderr??"");save("process.json",{source,prHead,observer:git("rev-parse","HEAD"),command:process.execPath,argv,cwd:root,status:result.status,signal:result.signal,error:result.error?.message??null,receipt});
assert.equal(result.error,undefined);assert.equal(result.signal,null);assert.equal(result.status,0,"both original current ecosystem specifications must pass");assert.match(result.stdout,/# tests 2\b/);assert.match(result.stdout,/# pass 2\b/);assert.match(result.stdout,/# fail 0\b/);assert.match(result.stdout,/# skipped 0\b/);
const added=fs.readdirSync(contextBase).filter(name=>!before.has(name));assert.equal(added.length,1);const filename=path.join(contextBase,added[0],"receipt.json");const bytes=fs.readFileSync(filename);const context=JSON.parse(bytes);assert.equal(context.assertion,"WHOLE_PACKET_PASSED");assert.equal(context.closed,true);assert.equal(context.providers.cli.sha256,receipt.binarySha256);assert.deepEqual(context.buildReceipt,receipt);assert.equal(context.expectedSha256,context.actualSha256);assert.equal(context.inputs.length,12);assert.equal(context.mirror.sha256,sha(Buffer.from(context.completeMirrorBytesBase64,"base64")));assert.ok(!context.cache.physical.startsWith(context.project.physical+path.sep));assert.equal(context.request.cacheEnvironment,context.cache.physical);
const producerPath=path.join(root,"target/differential/ecosystem-producer-qualification/receipt.json");const producerBytes=fs.readFileSync(producerPath);const producer=JSON.parse(producerBytes);assert.deepEqual(Object.keys(producer.runs).sort(),["baseline","negative","positive","restored"]);assert.ok(Object.values(producer.runs).every(row=>row&&row.process&&typeof row.process.stdout==="string"));assert.deepEqual(producer.providersBefore,producer.providersAfter);
save("qualified-current-summary.json",{source,prHead,observer:git("rev-parse","HEAD"),receipt,originalConsumer:target,originalAssertionsUnchanged:true,passed:2,failed:0,skipped:0,completeCacheContext:{path:filename,bytes:bytes.length,sha256:sha(bytes)},defaultProducerQualification:{path:producerPath,bytes:producerBytes.length,sha256:sha(producerBytes),runs:Object.keys(producer.runs)},currentSourceEcosystemQualification:true,publicPackageAcceptanceCredit:false,cm04Credit:false,cacheCustodyFeatureCredit:false});console.log(JSON.stringify({source,prHead,passed:2,failed:0,skipped:0}));
