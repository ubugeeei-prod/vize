import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {test} from 'node:test';
import {
  assertDirectPklRejected, serializedPklBuildControl, serializedPklSettings,
} from '../payloads/props/pkl.mjs';

// Untouched normal outputs from authenticated public 0.853.0 run47662661082.
const read = file => fs.readFileSync(new URL('fixtures/props-pkl/' + file, import.meta.url));
const evaluated = read('eval.stdout.bin');
const rejected = read('serialized-pkl.stderr.bin');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

test('the actual Pkl evaluator stdout is passed as the same complete raw Buffer', () => {
  assert.equal(evaluated.length, 78);
  assert.equal(hash(evaluated), '617d10810b6552f7a34faa38cbeed300f21d4a963a601758bda74dd299a6864c');
  const retained = Buffer.from(evaluated);
  assert.equal(serializedPklSettings(evaluated), evaluated);
  assert.deepEqual(evaluated, retained);
  const spaced = Buffer.concat([Buffer.from('\r\n '), evaluated, Buffer.from('\r\n')]);
  assert.equal(serializedPklSettings(spaced), spaced, 'do not parse and reserialize or trim settings');
});

test('the source-supported JSON build is positive and direct PKL admission stays negative', () => {
  const common = ['build', 'Layout.vue', '--format', 'json', '--output'];
  assert.deepEqual(serializedPklBuildControl('json'), {
    args: [...common, 'json-out', '--ssr', '--config', 'serialized-config.json'], status: 0,
  });
  assert.deepEqual(serializedPklBuildControl('pkl'), {
    args: [...common, 'pkl-out', '--ssr', '--config', 'serialized-config.pkl'], status: 1,
  });
  assert.throws(() => serializedPklBuildControl('yaml'));
});

test('false remains a required typed setting, with no coercion or cleanup', () => {
  for (const value of [true, 'false', 'error', null, undefined])
    assert.throws(() => serializedPklSettings(Buffer.from(JSON.stringify({compiler: {script: {propsDestructure: value}}}))));
  assert.throws(() => serializedPklSettings(Buffer.from('{}')));
  assert.throws(() => serializedPklSettings(Buffer.from('invalid JSON')));
  assert.throws(() => serializedPklSettings(evaluated.toString()));
});

test('only the exact observed direct-PKL admission failure is accepted', () => {
  assert.equal(rejected.length, 127);
  assert.equal(hash(rejected), '498643354ead53e1b05e2ac93080b19ecbd21554b91cffce5ad488516a72fb0c');
  const result = {status: 1, signal: null, stdout: Buffer.alloc(0), stderr: rejected};
  assertDirectPklRejected(result);
  for (const status of [0, 2, null]) assert.throws(() => assertDirectPklRejected({...result, status}));
  assert.throws(() => assertDirectPklRejected({...result, signal: 'SIGTERM'}));
  assert.throws(() => assertDirectPklRejected({...result, stdout: Buffer.from('unexpected')}));
  for (const stderr of [Buffer.from('pkl eval failed'), Buffer.from(rejected.toString().replace('Vite config', 'config')), Buffer.concat([rejected, Buffer.from('warning')])])
    assert.throws(() => assertDirectPklRejected({...result, stderr}));
});
