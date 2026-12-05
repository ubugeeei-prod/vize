import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {test} from 'node:test';
import {serialize} from 'node:v8';
import {sameRefusal} from '../payloads/props/native.mjs';

// Original normal JSON from public 0.845.0 run47550623834@df3331f2, row3.
// Authenticated candidate67046ed5/source839f1257. These are ordinary API
// records, not reconstructed expected products or an archive test fixture.
const hashes = {
  '0-input': '264e400a731588571936aa11c591dc22a8048d1e58367585e9671f040003f9cb',
  '1-results': '917fa09793a7914d79385b71d2fa58c724711fcf2e4b5ce16d440ac5b8b5041a',
  '2-single': '9f5b7e1f4d6d708fbd410f7b5f892aa3d966e119fc60e86540fd15de8456de95',
  '3-ssr-single': '9f5b7e1f4d6d708fbd410f7b5f892aa3d966e119fc60e86540fd15de8456de95',
  '4-targets': '37ee9c66ffa68091e71abd6de530294f98e24ed50d42a37bee691eb625c21883',
};
const originals = {};
const records = {};
for (const [name, sha256] of Object.entries(hashes)) {
  const bytes = fs.readFileSync(new URL(`fixtures/props44-requested-hashes/${name}.json`, import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, name);
  originals[name] = bytes;
  records[name] = JSON.parse(bytes);
}
const input = records['0-input'];
const single = records['2-single'];
const ssr = records['3-ssr-single'];
const routes = [
  [records['1-results'].results[0], single],
  [records['4-targets'].targets[0].results[0], single],
  [records['4-targets'].targets[1].results[0], ssr],
];

test('the actual requested-hash refusal records match all three batch/target routes', () => {
  assert.equal(input.stockIndex, 3);
  assert.equal(input.id, 'defineProps-bare-callee');
  assert.equal(input.batchOptions.includeHashes, true);
  assert.equal(createHash('sha256').update(input.source).digest('hex'), input.sourceSHA256);
  assert.deepEqual(single.errors, ['Props destructure is explicitly prohibited via config.']);
  assert.equal(single.code, '');
  assert.equal(single.templateHash, '6a3bde3e58446c32');
  assert.equal(single.scriptHash, 'a83d8cd7d300fead');
  const retained = serialize(records);
  for (const [actual, expected] of routes) sameRefusal(actual, expected, input.batchOptions.includeHashes);
  assert.deepEqual(serialize(records), retained, 'comparison must never change an observed API record');
  for (const [name, bytes] of Object.entries(originals))
    assert.deepEqual(fs.readFileSync(new URL(`fixtures/props44-requested-hashes/${name}.json`, import.meta.url)), bytes);
});

test('requested hashes cannot be missing, changed, or spuriously added', () => {
  for (const [actual, expected] of routes) {
    for (const key of ['templateHash', 'scriptHash']) {
      assert.throws(() => sameRefusal({...actual, [key]: undefined}, expected, true), key);
      assert.throws(() => sameRefusal({...actual, [key]: 'changed'}, expected, true), key);
    }
    assert.throws(() => sameRefusal({...actual, styleHash: 'spurious'}, expected, true));
  }
});

test('omitted and false requests require absent batch hashes', () => {
  for (const [actual, expected] of routes) {
    // A pure source-contract control for an unrequested hash payload. This is
    // not an observed output or replacement golden; the original stays intact.
    const absent = {...actual, templateHash: undefined, scriptHash: undefined, styleHash: undefined};
    sameRefusal(absent, expected);
    sameRefusal(absent, expected, false);
    assert.throws(() => sameRefusal(actual, expected));
    assert.throws(() => sameRefusal(actual, expected, false));
    assert.throws(() => sameRefusal(actual, expected, 'true'));
  }
});

test('hash requests do not weaken code, diagnostics, or other metadata checks', () => {
  const tamper = {
    code: 'unexpected code', map: '{}', css: 'p{}', errors: [],
    warnings: ['unexpected warning'], hasScoped: true, styles: [{}],
    customBlocks: [{}], macroArtifacts: [{}], moduleShape: {},
    typeProject: {}, dependencies: [],
  };
  for (const [actual, expected] of routes) {
    for (const [key, value] of Object.entries(tamper))
      assert.throws(() => sameRefusal({...actual, [key]: value}, expected, true), key);
    assert.throws(() => sameRefusal({...actual, errors: [...actual.errors, ...actual.errors]}, expected, true));
    assert.throws(() => sameRefusal({...actual, unexpectedMetadata: 1}, expected, true));
    assert.throws(() => sameRefusal(actual, {...expected, templateHash: undefined}, true));
  }
});
