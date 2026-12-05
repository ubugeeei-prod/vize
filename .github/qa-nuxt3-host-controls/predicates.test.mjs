import assert from 'node:assert/strict';
import test from 'node:test';
import { hostPredicate, successorPredicate } from './predicates.mjs';

const process = status => ({ status, signal: null, error: null });
const identity = { pid: 123, instance: '12345678-1234-4234-8234-123456789abc' };
const base = { kind: 'host-control-only diagnostic', productAcceptance: false, mode: 'public', hostFixture: 'fallback', launcherPid: 122, errors: [], passed: true, identityBefore: identity, hostMetadata: { status: 200, client: 'host-owned', server: 'host-owned' }, counter: '1', errorOverlays: 0, identityAfter: identity, noRestart: true };
const context = { mode: 'public', fixture: 'fallback', root: '/fixture/project', assertionLine: 69 };
test('fallback requires exact owned output, hydration and stable identity', () => {
  assert(hostPredicate(base, process(0), context).matches);
  for (const changed of [{ ...base, hostMetadata: { status: 200, client: 'authored-fallback', server: 'authored-fallback' } }, { ...base, counter: '0' }, { ...base, identityAfter: { ...identity, pid: 456 } }, { ...base, errors: ['browser crash'] }, { ...base, errorOverlays: 1 }]) assert(!hostPredicate(changed, process(0), context).matches);
});
test('original accepts only its exact host assertion and status1, never arbitrary failures', () => {
  const original = { ...base, hostFixture: 'original', passed: false, hostMetadata: { status: 200, client: '', server: '' } };
  let message;
  try { assert.deepEqual(original.hostMetadata, base.hostMetadata); } catch (error) { message = String(error); }
  original.error = message + '\n    at file:///fixture/project/host-only-probe.mjs:69:10\n';
  const expected = { ...context, fixture: 'original' };
  assert(hostPredicate(original, process(1), expected).matches);
  for (const status of [0, 2, 127]) assert(!hostPredicate(original, process(status), expected).matches);
  assert(!hostPredicate({ ...original, error: 'Error: native crash' }, process(1), expected).matches);
  assert(!hostPredicate({ ...original, error: message + '\n    at file:///fixture/project/host-only-probe.mjs:68:10\n' }, process(1), expected).matches);
  assert(!hostPredicate({ ...original, hostMetadata: { status: 200, client: '', server: null } }, process(1), expected).matches);
  assert(!hostPredicate(original, { status: 1, signal: 'SIGTERM', error: null }, expected).matches);
});
test('successor baseline requires successful command and stale metadata with passing host control', () => {
  const successor = { baseline: true, package: '@vizejs/nuxt', version: '0.843.0', nuxt: '3.19.3', launcherPid: 122, errors: [], passed: false, initial: { counter: '1', clientMeta: 'meta-one', server: { status: 200, value: 'meta-one' } }, identityBefore: identity, after: { clientMeta: 'meta-one', server: { status: 200, value: 'meta-one' } }, metadataErrorOverlays: 0, hostMetadata: base.hostMetadata, identityAfter: identity, errorOverlays: 0, noRestart: true };
  assert(successorPredicate(successor, process(0)).matches);
  assert(!successorPredicate(successor, process(1)).matches);
  assert(!successorPredicate({ ...successor, passed: true }, process(0)).matches);
  assert(!successorPredicate({ ...successor, after: { clientMeta: 'meta-two', server: { status: 200, value: 'meta-two' } } }, process(0)).matches);
  assert(!successorPredicate({ ...successor, error: 'unrelated assertion' }, process(0)).matches);
});
