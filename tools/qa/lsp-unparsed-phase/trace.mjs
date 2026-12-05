import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const driver=path.dirname(new URL(import.meta.url).pathname);
const output=process.env.QA_DIAGNOSTIC_OUTPUT;
assert(output,'explicit diagnostic output directory required');
fs.mkdirSync(output,{recursive:true});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
assert.equal(source,process.env.QA_EXPECTED_SOURCE);
fs.writeFileSync(path.join(output,'source.json'),JSON.stringify({
  source,driverSha:process.env.QA_DRIVER_SHA,actor:process.env.GITHUB_ACTOR,
  run:process.env.GITHUB_RUN_ID,qualificationCredit:false,
},null,2));
const hosts=[
  ['qualified',process.env.QA_QUALIFIED_NATIVE,'77dd575e73107c00cc95cbccc3764ab7210089b5634f75e219b61632bd5d230b'],
  ['original',process.env.QA_ORIGINAL_NATIVE,'4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4'],
].map(([label,file,expected])=>{
  assert(file,label+' native path required');
  const body=fs.readFileSync(file);
  const version=spawnSync(file,['--version'],{encoding:'utf8',timeout:10000});
  fs.writeFileSync(path.join(output,label+'-host.json'),JSON.stringify({
    label,file,bytes:body.length,sha256:sha(body),expectedSha256:expected,
    version:{status:version.status,stdout:version.stdout,stderr:version.stderr},
  },null,2));
  assert.equal(sha(body),expected);
  assert.equal(version.status,0);
  return {label,file,sha256:expected,bytes:body.length,version:version.stdout};
});
const receipt={
  schema:'vize.qa.unparsed-native-phase-observation.v1',qualificationCredit:false,
  source,driverSha:process.env.QA_DRIVER_SHA,actor:process.env.GITHUB_ACTOR,
  run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,
  originalNativeUpstream:'2bd066d87f5bafd315be9f40889d0a60b9e58e0b',
  qualifiedNativeUpstream:'d6c4afddb2c55f4a9dea7b59293a99a8fdea1799',
  rust:execFileSync('rustc',['-Vv'],{encoding:'utf8'}),hosts,observations:[],
  cargo:execFileSync('cargo',['-Vv'],{encoding:'utf8'}),
  rustupToolchain:process.env.RUSTUP_TOOLCHAIN,
  testInvocation:'cargo test --lib default test profile (not Nextest)',
  expectedFixed:process.env.QA_EXPECT_FIXED==='true',
};
assert.equal(receipt.rustupToolchain,'1.100.1');
assert(receipt.rust.startsWith('rustc 1.100.1 '));
assert(receipt.cargo.startsWith('cargo '));
console.log(JSON.stringify({source,driverSha:receipt.driverSha,rust:receipt.rust,
  cargo:receipt.cargo,rustupToolchain:receipt.rustupToolchain,
  testInvocation:receipt.testInvocation,hosts:hosts.map(({label,sha256})=>({label,sha256}))},null,2));
const proxy=path.join(output,'native-wire-proxy');
fs.copyFileSync(path.join(driver,'proxy.mjs'),proxy);
fs.chmodSync(proxy,0o755);
execFileSync(process.execPath,['--check',proxy]);
const target='crates/vize_maestro/src/ide/diagnostics/editor_unparsed_script_tests.rs';
const before=fs.readFileSync(target),observer=fs.readFileSync(path.join(driver,'observe.rs'));
assert(!before.includes(Buffer.from('qa_observe_unparsed_native_phase')));
fs.writeFileSync(path.join(output,'original-tests.rs'),before);
fs.appendFileSync(target,observer);
const after=fs.readFileSync(target);
assert.deepEqual(after.subarray(0,before.length),before);
receipt.observer={path:target,beforeSha256:sha(before),appendSha256:sha(observer),
  afterSha256:sha(after),originalPrefixByteIdentical:true,productionSourceModified:false};
fs.writeFileSync(path.join(output,'receipt.json'),JSON.stringify(receipt,null,2));
fs.writeFileSync(path.join(output,'observer.patch'),
  execFileSync('git',['diff','--',target]));
assert.deepEqual(execFileSync('git',['diff','--name-only'],{encoding:'utf8'}).trim().split(String.fromCharCode(10)),[target]);
const compile=spawnSync('cargo',['test','--locked','-p','vize_maestro','-p','vize_canon','--lib','--no-run','--message-format=json'],{
  encoding:'utf8',maxBuffer:128*1024*1024,timeout:1200000,
  env:{...process.env,RUST_MIN_STACK:'16777216'},
});
fs.writeFileSync(path.join(output,'build.stdout.bin'),compile.stdout??'');
fs.writeFileSync(path.join(output,'build.stderr.bin'),compile.stderr??'');
assert.equal(compile.status,0,compile.stderr?.slice(-4000));
const binaries=compile.stdout.split(String.fromCharCode(10)).flatMap(line=>{
  try{const row=JSON.parse(line);return row.reason==='compiler-artifact'&&
    ['vize_maestro','vize_canon'].includes(row.target?.name)&&row.profile?.test&&row.executable?
    [{name:row.target.name,file:row.executable}]:[];}catch{return [];}
});
assert.equal(binaries.length,2);
const binary=binaries.find(row=>row.name==='vize_maestro')?.file;
const canon=binaries.find(row=>row.name==='vize_canon')?.file;
assert(binary&&canon);
receipt.testBinary={path:binary,sha256:sha(fs.readFileSync(binary)),
  profile:'cargo test default test profile',package:'vize_maestro',features:'default'};
if(fs.existsSync('crates/vize_canon/src/lsp_client/editor_lsp/snapshot_source/protocol/protocol7/tests.rs')){
  const result=spawnSync(canon,['lsp_client::editor_lsp::snapshot_source::protocol::',
    '--nocapture','--color','never','--test-threads','1'],{
    encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024,
    env:{...process.env,VIZE_TEST_DISABLE_TSGO:'1',RUST_MIN_STACK:'16777216'},
  });
  fs.writeFileSync(path.join(output,'protocol-tests.stdout.bin'),result.stdout??'');
  fs.writeFileSync(path.join(output,'protocol-tests.stderr.bin'),result.stderr??'');
  receipt.protocolTests={status:result.status,signal:result.signal,error:result.error?.message??null,
    testBinarySha256:sha(fs.readFileSync(canon)),filter:'lsp_client::editor_lsp::snapshot_source::protocol::',
    stdoutSha256:sha(result.stdout??''),stderrSha256:sha(result.stderr??'')};
  fs.writeFileSync(path.join(output,'receipt.json'),JSON.stringify(receipt,null,2));
  assert.equal(result.status,0);
  for(const name of [
    'qualified_native_source_matches_the_independent_lsp_request_bytes',
    'complete_unicode_crlf_and_ecma_line_breaks_do_not_use_original_text',
    'unsupported_versions_reserved_bits_and_truncated_sections_refuse',
    'sentinel_root_utf16_span_and_all_extended_references_are_bounded',
    'source_identity_utf8_and_each_string_pair_are_validated_without_repair',
  ])assert(String(result.stdout).includes('::protocol7::tests::'+name+' ... ok'),name+' must execute');
}
if(fs.existsSync('crates/vize_canon/src/lsp_client/initial_diagnostics/native_diagnostics/protocol7_tests.rs')){
  const selector='lsp_client::initial_diagnostics::native_diagnostics::protocol7_tests::';
  const result=spawnSync(canon,[selector,'--nocapture','--color','never','--test-threads','1'],{
    encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024,
    env:{...process.env,VIZE_TEST_DISABLE_TSGO:'1',RUST_MIN_STACK:'16777216'},
  });
  fs.writeFileSync(path.join(output,'file-selection-tests.stdout.bin'),result.stdout??'');
  fs.writeFileSync(path.join(output,'file-selection-tests.stderr.bin'),result.stderr??'');
  receipt.fileSelectionTests={status:result.status,signal:result.signal,error:result.error?.message??null,
    filter:selector,stdoutSha256:sha(result.stdout??''),stderrSha256:sha(result.stderr??'')};
  fs.writeFileSync(path.join(output,'receipt.json'),JSON.stringify(receipt,null,2));
  assert.equal(result.status,0);
  assert(String(result.stdout).includes('validated_protocol7_selects_one_file_without_lending_project_wide_results ... ok'));
}else assert(!receipt.expectedFixed,'fixed replay requires the selected-files regression');
const prefix='ide::diagnostics::editor_unparsed_script_tests::';
const tests=[
  'an_unfinished_statement_reports_its_syntax_error_alone',
  'an_unclosed_block_keeps_the_script_parser_error',
  'a_statement_the_parser_recovers_from_keeps_its_type_errors',
  'a_member_name_being_typed_keeps_its_type_errors',
  'a_type_error_found_before_the_statement_was_typed_stays',
  'qa_observe_unparsed_native_phase',
];
for(const host of hosts)for(const mode of ['direct','wire'])for(const name of tests){
  const dir=path.join(output,host.label,mode,name);fs.mkdirSync(dir,{recursive:true});
  const env={...process.env};
  for(const key of ['CORSA_PATH','CORSA_EXECUTABLE','TSGO_PATH','TSGO_EXECUTABLE','TSRS_PATH',
    'TSRS_EXECUTABLE','VIZE_TEST_TSGO_PATH','VIZE_TEST_DISABLE_TSGO'])delete env[key];
  const executable=mode==='wire'?proxy:host.file;
  Object.assign(env,{CORSA_PATH:executable,TSGO_PATH:executable,VIZE_TEST_TSGO_PATH:executable,
    VIZE_TEST_REQUIRE_TSGO:'1',SOURCE_SHA:source,RUST_MIN_STACK:'16777216',
    VIZE_TRACE_EDITOR_PREPARATION:'1',QA_NATIVE_REAL:host.file,QA_NATIVE_WIRE:path.join(dir,'wire')});
  const result=spawnSync(binary,[prefix+name,'--exact','--nocapture','--color','never','--test-threads','1'],{
    env,encoding:'utf8',maxBuffer:64*1024*1024,timeout:180000,
  });
  const stdout=Buffer.from(result.stdout??''),stderr=Buffer.from(result.stderr??'');
  fs.writeFileSync(path.join(dir,'stdout.bin'),stdout);fs.writeFileSync(path.join(dir,'stderr.bin'),stderr);
  const actual=(String(result.stdout??'')+String.fromCharCode(10)+String(result.stderr??'')).split(String.fromCharCode(10))
    .filter(line=>line.trimStart().startsWith('left:')||line.trimStart().startsWith('right:'));
  const row={host:host.label,mode,name,status:result.status,signal:result.signal,
    error:result.error?.message??null,stdoutSha256:sha(stdout),stderrSha256:sha(stderr),
    actual,executable,nativeSha256:host.sha256,arguments:[prefix+name,'--exact','--nocapture',
      '--color','never','--test-threads','1']};
  fs.writeFileSync(path.join(dir,'process.json'),JSON.stringify(row,null,2));
  receipt.observations.push(row);
  fs.writeFileSync(path.join(output,'receipt.json'),JSON.stringify(receipt,null,2));
  assert(!result.error&&!result.signal,'native observation must complete normally');
  assert([0,101].includes(result.status),'only a completed Rust test result is observed');
  assert(String(result.stdout).includes('running 1 test'),'the exact case must execute');
}
for(const host of hosts)for(const name of tests){
  const direct=receipt.observations.find(row=>row.host===host.label&&row.mode==='direct'&&row.name===name);
  const wire=receipt.observations.find(row=>row.host===host.label&&row.mode==='wire'&&row.name===name);
  assert.equal(wire.status,direct.status,'wire proxy must not change the test outcome');
  assert.deepEqual(wire.actual,direct.actual,'wire proxy must preserve actual/expected assertion vectors');
}
receipt.complete=true;
if(receipt.expectedFixed)assert(receipt.observations.every(row=>row.status===0),
  'the fixed-source replay requires every exact original test to pass on both pinned hosts');
fs.writeFileSync(path.join(output,'receipt.json'),JSON.stringify(receipt,null,2));
console.log(JSON.stringify({qualificationCredit:false,source,hosts:hosts.map(h=>({label:h.label,sha256:h.sha256})),
  observations:receipt.observations.map(({host,mode,name,status})=>({host,mode,name,status}))},null,2));
