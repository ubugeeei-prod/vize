import assert from 'node:assert/strict';
import test from 'node:test';
import { assertBinaryIdentity } from './qualification.mjs';

const target = { sha256: '77dd575e73107c00cc95cbccc3764ab7210089b5634f75e219b61632bd5d230b', bytes: 36698345 };
const exact = { ...target, mode: 0o100755, isRegularFile: true };
test('exact byte identity and executable mode qualify the binary gate', () => {
  assert.doesNotThrow(() => assertBinaryIdentity(exact, target));
});
test('the right version cannot rescue a different hash or size', () => {
  assert.throws(() => assertBinaryIdentity({ ...exact, sha256: '0'.repeat(64), version: 'Version 7.1.0-dev\n' }, target), /SHA-256/);
  assert.throws(() => assertBinaryIdentity({ ...exact, bytes: target.bytes + 1, version: 'Version 7.1.0-dev\n' }, target), /byte length/);
});
test('non-files and lost executable mode cannot qualify a provider', () => {
  assert.throws(() => assertBinaryIdentity({ ...exact, isRegularFile: false }, target), /regular file/);
  assert.throws(() => assertBinaryIdentity({ ...exact, mode: 0o100644 }, target), /executable mode/);
});
