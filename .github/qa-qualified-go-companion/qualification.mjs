import assert from 'node:assert/strict';

export function assertBinaryIdentity(actual, expected) {
  assert.equal(actual.isRegularFile, true, 'Companion output must be a regular file');
  assert.equal(actual.sha256, expected.sha256, 'Exact companion SHA-256 before any execution');
  assert.equal(actual.bytes, expected.bytes, 'Exact companion byte length');
  assert((actual.mode & 0o111) !== 0, 'Companion must have executable mode before packaging');
}
