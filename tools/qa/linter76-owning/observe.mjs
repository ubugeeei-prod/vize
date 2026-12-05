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
  headers:{Authorization:`Bearer ${process.env.GH_TOKEN}`,'User-Agent':'vize-linter76-qualification'},redirect:'manual'});
assert.equal(response.status,302);
const download=await fetch(response.headers.get('location'),{signal:AbortSignal.timeout(120000)});
assert.equal(download.status,200);
const zip=Buffer.from(await download.arrayBuffer());
assert.equal(zip.length,pins.artifact.zipBytes);
assert.equal(hash(zip),pins.artifact.zipSha256);
const zipPath=path.join(output,'source-cli.zip');
fs.writeFileSync(zipPath,zip);
const archiveRoot=fs.realpathSync(fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'linter76-cli-')));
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
assert.notEqual(String(process.env.GITHUB_RUN_ID),String(pins.producerRun));
for(const [name,tree]of Object.entries(pins.sourceTrees))assert.equal(git('rev-parse',`HEAD:${name}`),tree,name);
const beforeRoot=fs.realpathSync(fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'linter76-prior-metadata-')));
for(const [file,sha256]of Object.entries(pins.beforeModules)){
 const bytes=execFileSync('git',['--no-replace-objects','show',`${pins.beforeReference}:${file}`],{cwd:root});
 assert.equal(hash(bytes),sha256);const dest=path.join(beforeRoot,file);
 fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes,{flag:'wx'});
}
const current=await import(pathToFileURL(path.join(root,'tests/differential/linter-native.ts')).href);
const previous=await import(pathToFileURL(path.join(beforeRoot,'tests/differential/linter-native.ts')).href);
const api=await import(pathToFileURL(path.join(root,'tests/differential/linter-api.ts')).href);
const loaded=api.loadLinterManifest(path.join(root,'tests/_fixtures/differential/linter/manifest.json'),root);
assert.equal(loaded.manifestSha256,pins.manifestSha256);assert.equal(loaded.cases.length,904);
const changed=[];const reasons=[];
for(const fixture of loaded.cases){
 const before=previous.expectedNativeReason(fixture),after=current.expectedNativeReason(fixture);
 if(JSON.stringify(before)!==JSON.stringify(after))changed.push({id:fixture.id,before,after});
 reasons.push({id:fixture.id,inputSha256:hash(fixture.input),expectedReason:after});
}
assert.deepEqual(changed.map(row=>row.id).sort(),[...pins.changedCaseIds].sort());
write('metadata-only-capability-comparison.json',{beforeReference:pins.beforeReference,
 qualification:'Only expected capability metadata, never native execution credit',
 originalCases:904,unchangedOtherCaseReasons:902,changed,reasonsSha256:hash(Buffer.from(JSON.stringify(reasons)))});
write('identity.json',{schema:'vize.linter76.cross-run-qualification.v1',
 sourceHead:pins.sourceHead,testedMerge:pins.testedMerge,sourceTree:pins.sourceTree,
 diagnostic:{driver:process.env.QA_DRIVER_SHA,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT},
 cliProducer:{run:pins.producerRun,artifact:pins.artifact,identity:envelope.identity,
  receiptSha256:hash(envelopeBytes),members:envelope.members,role:'VueElementAdmin CLI only; not the native observer'},
 nativeObserver:{role:'Original test builds lint_history_observer from current committed source with normal default features; no retained executable or result is supplied'},
 sourceFiles:pins.sourceFiles,sourceTrees:pins.sourceTrees,tests:pins.tests});
const environment={...process.env,VIZE_TEST_BIN:path.join(root,CLI_MEMBERS[0]),
 VIZE_LSP_BIN:path.join(root,CLI_MEMBERS[0]),VIZE_LSP_REQUIRE_SOURCE_BUILD:'1',VIZE_TOOLING_TEST_TIER:'merge'};
for(const name of ['NODE_TEST_CONTEXT','VIZE_SOURCE_CLI_RECEIPT_SHA256','VIZE_SOURCE_CLI_USE_RECEIPT_SHA256',
 'VIZE_LINTER_API_EVIDENCE_DIR'])delete environment[name];
const run=(label,args,timeout)=>{
 const result=spawnSync(process.execPath,['--test','--test-reporter=tap',...args],{
  cwd:root,env:environment,encoding:'utf8',timeout,maxBuffer:32*1024*1024});
 fs.writeFileSync(path.join(output,label+'.tap'),result.stdout??'');
 fs.writeFileSync(path.join(output,label+'.stderr'),result.stderr??'');
 write(label+'-process.json',{status:result.status,signal:result.signal,error:result.error?.message??null});
 assert.equal(result.error,undefined);assert.equal(result.signal,null);assert.equal(result.status,0);
 return result.stdout;
};
const tap=run('original-native-six-tests',pins.tests,900000);
for(const line of ['# tests 6','# pass 6','# fail 0','# skipped 0'])assert(tap.includes(line),line);
const reportPath=path.join(root,'target/differential/linter-api/report.json');
const report=JSON.parse(fs.readFileSync(reportPath));
assert.equal(report.sourceRevision,pins.testedMerge);assert.equal(report.manifestSha256,pins.manifestSha256);
api.validateLinterReport(loaded,report,report.buildReceipt);
assert.equal(report.buildReceipt.source.sourceRevision,pins.testedMerge);
assert.equal(report.buildReceipt.source.sourceTree,pins.sourceTree);
assert.deepEqual(report.buildReceipt.artifact.features,[]);
assert.equal(report.buildReceipt.profileName,'ci');assert.equal(report.buildReceipt.offline,false);
assert.deepEqual(report.summary,{plannedCases:904,legacyMatches:904,legacyFailures:0,baselineDrift:0,
 nativeUnsupported:875,nativeFailures:0,nativeHandled:29,nativeEquivalent:29,pairedComparisons:29});
let nativeAttempts=0,legacyAttempts=0;
for(const row of report.rows){
 for(const channel of ['legacy','native']){
  assert.equal(row[channel].attempts.length,2,row.id);
  const attempts=row[channel].attempts;
  assert.equal(attempts[0].stdoutBase64,attempts[1].stdoutBase64,`${row.id}/${channel} whole repeat`);
  for(const attempt of attempts){
   const stdout=Buffer.from(attempt.stdoutBase64,'base64'),stderr=Buffer.from(attempt.stderrBase64,'base64');
   assert.equal(stdout.toString('base64'),attempt.stdoutBase64);assert.equal(stderr.toString('base64'),attempt.stderrBase64);
   assert.equal(hash(stdout),attempt.stdoutSha256);assert.equal(hash(stderr),attempt.stderrSha256);
   assert.equal(stderr.length,0);assert.equal(attempt.exitStatus,0);
   assert.equal(attempt.signal,null);assert.equal(attempt.processError,null);
  }
  if(channel==='native')nativeAttempts+=2;else legacyAttempts+=2;
 }
}
assert.equal(nativeAttempts,1808);assert.equal(legacyAttempts,1808);
const admin=run('original-vue-element-admin-lint',[
 '--test-name-pattern='+pins.adminPattern,pins.adminTest],180000);
for(const line of ['# tests 1','# pass 1','# fail 0','# skipped 0'])assert(admin.includes(line),line);
assert(admin.includes('vue-element-admin linter reports and repairs one exact legacy SFC edit'));
const observer=report.buildReceipt.artifact.executable;
assert.equal(hash(fs.readFileSync(observer)),report.buildReceipt.artifact.sha256);
const summary={sourceHead:pins.sourceHead,testedMerge:pins.testedMerge,sourceTree:pins.sourceTree,
 originalNativeTests:{pass:6,fail:0,skip:0},adminLint:{pass:1,fail:0,
 excluded:3,reportedSkipped:0,exclusion:'Pinned Node24 name filter does not register the three non-owned tests; no compiler/formatter/checker qualification credit'},
 rows:904,nativeAttempts,legacyAttempts,summary:report.summary,
 oldOther902ExpectedReasonsUnchanged:true,observerSha256:report.buildReceipt.artifact.sha256,
 sourceFilesUnchanged:Object.entries(pins.sourceFiles).every(([file,sha256])=>hash(read(file))===sha256),
 cliUnchanged:hash(read(CLI_MEMBERS[0]))===pins.binarySha256,sourceCheckoutUnmodified:git('status','--porcelain')===''};
write('completion.json',summary);assert(summary.sourceFilesUnchanged&&summary.cliUnchanged&&summary.sourceCheckoutUnmodified);
console.log(JSON.stringify(summary));
