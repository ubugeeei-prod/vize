import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const root=fs.realpathSync(process.cwd());
const output=process.env.QA_DIAGNOSTIC_OUTPUT;
assert(output);
fs.mkdirSync(output,{recursive:true});
const pins=JSON.parse(fs.readFileSync(new URL('./pins.json',import.meta.url),'utf8'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const write=(file,value)=>fs.writeFileSync(path.join(output,file),JSON.stringify(value,null,2)+'\n');
const git=(...args)=>execFileSync('git',['--no-replace-objects',...args],{encoding:'utf8',cwd:root}).trim();
const read=file=>fs.readFileSync(path.join(root,file));
assert.equal(git('rev-parse','HEAD'),pins.testedMerge);
assert.equal(git('rev-parse','HEAD^{tree}'),pins.sourceTree);
assert.equal(git('status','--porcelain'),'');
for(const [file,sha256] of Object.entries(pins.sourceFiles))assert.equal(hash(read(file)),sha256,file);
write('source-preflight.json',{driver:process.env.QA_DRIVER_SHA,actualRun:process.env.GITHUB_RUN_ID,
  actualAttempt:process.env.GITHUB_RUN_ATTEMPT,actualWorkflowSha:process.env.GITHUB_SHA,
  sourceHead:pins.sourceHead,testedMerge:pins.testedMerge,sourceTree:pins.sourceTree,
  sourceFiles:pins.sourceFiles,node:process.version});

const metadata=JSON.parse(execFileSync('gh',['api',`repos/ubugeeei-prod/vize/actions/artifacts/${pins.artifact.id}`],{encoding:'utf8'}));
write('artifact-metadata.json',metadata);
assert.equal(metadata.id,pins.artifact.id);
assert.equal(metadata.workflow_run.id,pins.producerRun);
assert.equal(metadata.workflow_run.head_sha,pins.sourceHead);
assert.equal(metadata.name,pins.artifact.name);
assert.equal(metadata.size_in_bytes,pins.artifact.zipBytes);
assert.equal(metadata.digest,`sha256:${pins.artifact.zipSha256}`);
assert.equal(metadata.expired,false);
const response=await fetch(`https://api.github.com/repos/ubugeeei-prod/vize/actions/artifacts/${pins.artifact.id}/zip`,{
  headers:{Authorization:`Bearer ${process.env.GH_TOKEN}`,'User-Agent':'vize-call-hierarchy-qualification'},redirect:'manual'});
assert.equal(response.status,302);
const download=await fetch(response.headers.get('location'),{signal:AbortSignal.timeout(120000)});
assert.equal(download.status,200);
const zip=Buffer.from(await download.arrayBuffer());
assert.equal(zip.length,pins.artifact.zipBytes);
assert.equal(hash(zip),pins.artifact.zipSha256);
const zipPath=path.join(output,'source-cli.zip');
fs.writeFileSync(zipPath,zip);
const archiveRoot=fs.realpathSync(fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'call-hierarchy-cli-')));
execFileSync('python3',['-c',
  'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1]); assert z.namelist()==["source-cli.tar.gz"]; z.extract("source-cli.tar.gz",sys.argv[2])',zipPath,archiveRoot]);
fs.unlinkSync(zipPath);
const archive=path.join(archiveRoot,'source-cli.tar.gz');
const {CLI_MEMBERS,TRANSPORT_MEMBER,ORACLE_RECIPE,regularMember,physicalParent}=
  await import(pathToFileURL(path.join(root,'tools/support/compat/github/source-cli-identity.ts')).href);
const {BUILD_RECIPE,expectedBuildIdentity,validateBuildReceipt}=
  await import(pathToFileURL(path.join(root,'tests/differential/build-receipt.ts')).href);
const entries=execFileSync('tar',['-tzf',archive],{encoding:'utf8'}).trim().split('\n');
assert.deepEqual(entries,[...CLI_MEMBERS,TRANSPORT_MEMBER]);
assert.deepEqual(execFileSync('tar',['-tvzf',archive],{encoding:'utf8'}).trim().split('\n').map(line=>line[0]),['-','-','-','-']);
execFileSync('tar',['-xzf',archive,'--no-same-owner','-C',archiveRoot]);
const envelopeBytes=fs.readFileSync(path.join(archiveRoot,TRANSPORT_MEMBER));
fs.writeFileSync(path.join(output,'source-build-original.json'),envelopeBytes);
assert.equal(hash(envelopeBytes),pins.producerEnvelopeSha256);
const envelope=JSON.parse(envelopeBytes);
assert.equal(envelope.identity.sourceRevision,pins.testedMerge);
assert.equal(envelope.identity.sourceTree,pins.sourceTree);
assert.equal(envelope.identity.runId,String(pins.producerRun));
assert.equal(envelope.identity.runAttempt,'1');
assert.equal(envelope.identity.platform,'linux');
assert.equal(envelope.identity.arch,'x64');
assert.equal(envelope.recipe,BUILD_RECIPE);
assert.equal(envelope.oracleRecipe,ORACLE_RECIPE);
assert.equal(regularMember(archiveRoot,TRANSPORT_MEMBER).mode,0o644);
assert.deepEqual(envelope.members.map(member=>member.path),CLI_MEMBERS);
assert.deepEqual(envelope.members,CLI_MEMBERS.map(file=>regularMember(archiveRoot,file)));
assert.deepEqual(envelope.members.map(member=>member.mode),[0o755,0o644,0o755]);
assert.equal(envelope.members[0].sha256,pins.binarySha256);
for(const member of envelope.members){
  assert(member.bytes>0);
  physicalParent(root,member.path);
  assert(!fs.existsSync(path.join(root,member.path)),'Pre-existing source binary member is forbidden');
  fs.copyFileSync(path.join(archiveRoot,member.path),path.join(root,member.path),fs.constants.COPYFILE_EXCL);
  fs.chmodSync(path.join(root,member.path),member.mode);
}
assert.deepEqual(envelope.members,CLI_MEMBERS.map(file=>regularMember(root,file)));
const receiptBytes=read(CLI_MEMBERS[1]);
fs.writeFileSync(path.join(output,'differential-build-original.json'),receiptBytes);
const receipt=JSON.parse(receiptBytes);
validateBuildReceipt(receipt,expectedBuildIdentity(root));
assert.equal(execFileSync(path.join(root,CLI_MEMBERS[0]),['--version'],{encoding:'utf8'}).trim(),receipt.cliVersion);
const {stableTypeScriptRuntimePath}=await import(pathToFileURL(path.join(root,'tests/tooling/support/typecheck-dependency.ts')).href);
const provider=fs.realpathSync(stableTypeScriptRuntimePath(root));
const providerSha256=hash(fs.readFileSync(provider));
assert.equal(providerSha256,pins.providerSha256);
const providerVersion=execFileSync(provider,['--version'],{encoding:'utf8'}).trim();
assert.equal(providerVersion,'Version 7.0.2');
assert(fs.statSync(path.join(root,'tests/node_modules/vue/package.json')).isFile());
write('identity.json',{schema:'vize.call-hierarchy.cross-run-qualification.v1',
  sourceHead:pins.sourceHead,testedMerge:pins.testedMerge,sourceTree:pins.sourceTree,
  diagnostic:{driver:process.env.QA_DRIVER_SHA,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT},
  producer:{run:pins.producerRun,artifact:pins.artifact,identity:envelope.identity,
    receiptSha256:hash(envelopeBytes),archiveSha256:hash(fs.readFileSync(archive)),members:envelope.members},
  provider:{path:provider,sha256:providerSha256,version:providerVersion},
  sourceFiles:pins.sourceFiles,originalTestsUnmodified:true,
  qualification:'Original two stdio tests executed in a distinct diagnostic run using a byte-verified existing source binary. This is not same-run shared-source-cli restore qualification.'});
const environment={...process.env,VIZE_LSP_BIN:path.join(root,CLI_MEMBERS[0]),
  VIZE_LSP_REQUIRE_SOURCE_BUILD:'1',VIZE_TEST_REQUIRE_TSGO:'1',CORSA_PATH:provider};
for(const name of ['NODE_TEST_CONTEXT','CORSA_BIN','CORSA_EXECUTABLE','TSGO_PATH','TSGO_EXECUTABLE','TSRS_PATH','TSRS_EXECUTABLE',
  'VIZE_SOURCE_CLI_RECEIPT_SHA256','VIZE_SOURCE_CLI_USE_RECEIPT_SHA256'])delete environment[name];
const result=spawnSync(process.execPath,['--test','--test-reporter=tap',pins.test],{
  cwd:root,env:environment,encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
fs.writeFileSync(path.join(output,'original-two-tests.tap'),result.stdout??'');
fs.writeFileSync(path.join(output,'original-two-tests.stderr'),result.stderr??'');
process.stdout.write(result.stdout??'');
process.stderr.write(result.stderr??'');
const summary={status:result.status,signal:result.signal,error:result.error?.message??null,
  sourceFilesUnchanged:Object.entries(pins.sourceFiles).every(([file,sha256])=>hash(read(file))===sha256),
  binaryUnchanged:hash(read(CLI_MEMBERS[0]))===pins.binarySha256,
  providerUnchanged:hash(fs.readFileSync(provider))===pins.providerSha256,
  sourceCheckoutUnmodified:git('status','--porcelain')===''};
write('completion.json',summary);
assert.equal(result.error,undefined);
assert.equal(result.signal,null);
assert.equal(result.status,0);
for(const opened of ['unopened','open'])assert(result.stdout.includes(`ok ${opened==='unopened'?1:2} - named Vue functions retain call hierarchy through ${opened} SFC dependencies`));
for(const line of ['# tests 2','# pass 2','# fail 0','# skipped 0'])assert(result.stdout.includes(line),line);
assert(Object.entries(summary).filter(([key])=>key.endsWith('Unchanged')||key==='sourceCheckoutUnmodified').every(([,value])=>value===true));
