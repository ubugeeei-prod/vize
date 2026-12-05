import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, harness, rustcFeatures, sameImage, suite } from './contract.mjs';
const artifact = (features = ['glyph'], extra = {}) => JSON.stringify({ reason: 'compiler-artifact', target: { name: 'vize_maestro', kind: ['lib'] }, profile: { test: true }, features, executable: '/fresh/ci/deps/maestro', fresh: false, ...extra });
const binding = { required_test_suffixes: ['ide::context::required'], native_only_test_suffixes: ['native_capture'] };
const terminal = '{\"reason\":\"build-finished\",\"success\":true}\n';
const listed = terminal + 'ide::context::required: test\nother: test\n';
const pretty = listed + '\n2 tests, 0 benchmarks\n';
const passed = 'running 2 tests\ntest result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.1s\n';
test('actual Cargo artifact accepts only one fresh glyph-only library harness', () => {
  assert.equal(harness(artifact(), ['glyph']), '/fresh/ci/deps/maestro');
  for (const text of ['', artifact()+'\n'+artifact(), artifact(['glyph','native']), artifact(['glyph','default']), artifact(['glyph'], { fresh: true })]) assert.throws(() => harness(text,['glyph']));
});
test('actual rustc invocation detects inherited native cfg outside Cargo feature metadata', () => {
  const command = `Running rustc --crate-name vize_maestro --test --cfg 'feature="glyph"' --check-cfg 'cfg(feature, values("native", "glyph"))'`;
  assert.equal(rustcFeatures(command,['glyph']),command);
  for (const bad of ['', command+'\n'+command, command+` --cfg 'feature = "native"'`, command.replace('feature="glyph"','feature="default"')]) assert.throws(() => rustcFeatures(bad,['glyph']));
});
test('full catalog requires original cases and refuses native-only, duplicate and mismatched totals', () => {
  assert.equal(catalog(listed,binding).length,2); assert.equal(catalog(pretty,binding).length,2);
  for (const bad of ['', listed.replace('required','missing'), listed.replace('other','x::native_capture'), listed.replace('other','ide::context::required'), pretty.replace('2 tests','3 tests'), pretty.replace('0 benchmarks','1 benchmark'), pretty+'2 tests, 0 benchmarks\n', listed+'unknown output\n', listed+'{bad JSON}\n', listed.replace(terminal,''), terminal+listed, listed.replace('true','false'), '{"reason":"unplanned"}\n'+listed]) assert.throws(() => catalog(bad,binding));
  const shortened = catalog(listed.replace('other: test\n',''),binding);
  assert.throws(() => suite(passed,shortened), 'full suite must reconcile every catalog name even without a terse footer');
});
test('full execution reconciles exact catalog and refuses every failed/ignored/filtered or duplicate envelope', () => {
  assert.equal(suite(passed,['a','b']).passed,2);
  for (const bad of ['',passed+passed,passed.replace('2 passed','1 passed'),passed.replace('0 failed','1 failed'),passed.replace('0 ignored','1 ignored'),passed.replace('0 filtered out','1 filtered out'),passed.replace('running 2','running 1')]) assert.throws(() => suite(bad,['a','b']));
});
test('same bytes cannot lend image identity from another inode/path or late mutation', () => {
  const image = { path:'/image',bytes:3,sha256:'abc',dev:'1',ino:'2',mode:'3',mtimeNs:'4',ctimeNs:'5' };
  sameImage(image,{...image});
  for(const key of Object.keys(image)) assert.throws(()=>sameImage(image,{...image,[key]:key==='bytes'?4:'changed'}));
});
