import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { scripts, root, version, save, read, hash, run, requireSuccess, caseResult, probe, install } from './evidence.mjs';

install({ vize: version, lightningcss: '1.33.0' });
run('registry-lightningcss', 'npm', ['view', 'lightningcss@1.33.0', 'version', 'dist', '--json']);
const cli = path.join(root, 'node_modules/.bin/vize');
const cliVersion = run('cli-version', cli, ['--version']);
requireSuccess(cliVersion, 'Published formatter CLI');
assert.match(cliVersion.stdout, new RegExp(`\\b${version.replaceAll('.', '\\.')}\\b`));
await probe('formatter-css-default-fallback', () => {
  const fixture = read(path.join(scripts, 'fixtures/formatter-css-default-fallback.json'));
  const expected = fixture.observed;
  const input = expected.source.code;
  const app = path.join(root, 'App.vue');
  fs.writeFileSync(path.join(root, 'Original.vue'), input);
  fs.writeFileSync(app, input);
  fs.writeFileSync(path.join(root, 'ExpectedCorrect.vue'), expected.fixed.code);
  save('css-default-reference.json', fixture);
  save('css-default-input.vue', input);
  const first = run('css-default-write-first', cli, ['fmt', '--no-config', '--write', app]);
  const firstOutput = fs.readFileSync(app, 'utf8');
  fs.writeFileSync(path.join(root, 'First.vue'), firstOutput);
  save('css-default-first.vue', firstOutput);
  const second = run('css-default-write-second', cli, ['fmt', '--no-config', '--write', app]);
  const secondOutput = fs.readFileSync(app, 'utf8');
  fs.writeFileSync(path.join(root, 'Second.vue'), secondOutput);
  save('css-default-second.vue', secondOutput);
  const snapshot = (text, filename) => ({ text, bytes: Buffer.byteLength(text), sha256: hash(path.join(root, filename)) });
  const bytes = { input: snapshot(input, 'Original.vue'), first: snapshot(firstOutput, 'First.vue'), second: snapshot(secondOutput, 'Second.vue'), referenceCorrect: snapshot(expected.fixed.code, 'ExpectedCorrect.vue'), firstStatus: first.status, secondStatus: second.status, firstSignal: first.signal, secondSignal: second.signal, idempotent: firstOutput === secondOutput };
  save('css-default-bytes.json', bytes);
  const raw = run('css-default-semantics', process.execPath, [path.join(scripts, 'formatter-css-default-oracle.mjs'), root]);
  requireSuccess(raw, 'Actual public Lightning CSS independent oracle');
  const semantic = JSON.parse(raw.stdout);
  save('css-default-semantics.json', semantic);
  const healthy = first.status === 0 && second.status === 0 && first.signal === null && second.signal === null && !first.error && !second.error && semantic.lightningcss === '1.33.0' && [semantic.input, semantic.first, semantic.second, semantic.referenceCorrect].every(row => equal(row.warnings, []));
  const knownRed = healthy && bytes.input.bytes === 133 && firstOutput === expected.broken.code && bytes.first.bytes === 123 && semantic.input.code === expected.source.minified && semantic.first.code === expected.broken.minified && semantic.referenceCorrect.code === expected.fixed.minified && semantic.referenceCorrect.code === semantic.input.code;
  // This one-off proves only the supplied first-pass public corruption.
  // The concrete second-pass bytes/status/semantics are retained independently.
  caseResult('formatter-css-default-fallback', { bytes, semantic }, false, knownRed);
});
