import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSource, validateProvider, validateCli, sameProvider, validateOracleEnvironment } from './guard.mjs';
const binding = { source_merge: 'a'.repeat(40), source_files: [{ path: 'source.rs', bytes: 3, sha256: 'b'.repeat(64) }], native: { name: '@typescript/typescript-linux-x64', version: '7.0.2', bytes: 24, sha256: 'c'.repeat(64) } };
test('physical source pins reject missing, duplicate, resized and changed bytes', () => {
  const row = { relative: 'source.rs', bytes: 3, sha256: 'b'.repeat(64) }; validateSource([row], binding);
  for (const rows of [[], [row, row], [{ ...row, bytes: 4 }], [{ ...row, sha256: 'd'.repeat(64) }]]) assert.throws(() => validateSource(rows, binding));
});
test('provider requires exact original package version and ELF bytes/hash', () => {
  const pkg = { name: binding.native.name, version: '7.0.2' }, image = { bytes: 24, sha256: binding.native.sha256 }; validateProvider(pkg, image, binding);
  for (const [p, i] of [[{ ...pkg, version: '7.0.3' }, image], [pkg, { ...image, bytes: 25 }], [pkg, { ...image, sha256: 'd'.repeat(64) }]]) assert.throws(() => validateProvider(p, i, binding));
});
test('same-run source CLI receipt rejects foreign source/profile/path/image/version', () => {
  const image = { sha256: 'e'.repeat(64) }; const row = { schema: 'vize.differential.build', version: 1, recipe: 'cargo build --profile ci -p vize', sourceRevision: binding.source_merge, binaryPath: 'target/ci/vize', binarySha256: image.sha256, cliVersion: 'vize 0.1.0-dev' }; validateCli(row, image, binding, '0.1.0');
  for (const change of [{ sourceRevision: 'f'.repeat(40) }, { recipe: 'cargo build --release -p vize' }, { binaryPath: 'target/debug/vize' }, { binarySha256: 'f'.repeat(64) }, { cliVersion: 'vize 0.2.0-dev' }]) assert.throws(() => validateCli({ ...row, ...change }, image, binding, '0.1.0'));
});
test('identical provider bytes do not authorize substituted path/inode or changed timestamps', () => {
  const row = { path: '/same', bytes: 24, sha256: 'c', dev: '1', ino: '2', mode: '365', mtimeNs: '3', ctimeNs: '4' }; sameProvider(row, { ...row });
  for (const key of Object.keys(row)) assert.throws(() => sameProvider(row, { ...row, [key]: String(row[key]) + 'x' }));
});
test('capture bypass, disabled backend, signal/preload/tool overrides and extra sampler are refused', () => {
  validateOracleEnvironment({}); validateOracleEnvironment({ VIZE_GOLDEN_CAPTURE: '' });
  for (const name of ['VIZE_GOLDEN_CAPTURE', 'VIZE_TEST_DISABLE_TSGO', 'GODEBUG', 'LD_PRELOAD', 'VALGRIND_OPTS', 'VIZE_LSP_CURRENT_BASELINE']) assert.throws(() => validateOracleEnvironment({ [name]: '1' }));
});
