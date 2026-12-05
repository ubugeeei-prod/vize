import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const owned = { status: 200, client: 'host-owned', server: 'host-owned' };
const blank = { status: 200, client: '', server: '' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function identity(value) {
  assert.deepEqual(Object.keys(value).sort(), ['instance', 'pid']);
  assert(Number.isSafeInteger(value.pid) && value.pid > 0);
  assert.match(value.instance, uuid);
}
function processOutcome(command, status) {
  assert.equal(command.status, status, 'Exact process status');
  assert.equal(command.signal, null, 'No process signal');
  assert.equal(command.error, null, 'No launch or timeout error');
}
function hostHealth(receipt) {
  assert(Number.isSafeInteger(receipt.launcherPid) && receipt.launcherPid > 0);
  identity(receipt.identityBefore); identity(receipt.identityAfter);
  assert.deepEqual(receipt.identityBefore, receipt.identityAfter, 'Same server PID and UUID');
  assert.equal(receipt.noRestart, true);
  assert.deepEqual(receipt.errors, []);
  assert.equal(receipt.errorOverlays, 0);
}
export function hostPredicate(receipt, command, { mode, fixture, root, assertionLine }) {
  try {
    const original = fixture === 'original';
    assert(['stock', 'public', 'qualified-bridge'].includes(mode));
    assert(['original', 'fallback'].includes(fixture));
    const fields = ['kind', 'productAcceptance', 'mode', 'hostFixture', 'launcherPid', 'errors', 'passed', 'identityBefore', 'hostMetadata', 'counter', 'errorOverlays', 'identityAfter', 'noRestart', ...(original ? ['error'] : [])];
    assert.deepEqual(Object.keys(receipt).sort(), fields.sort(), 'Complete host receipt schema');
    processOutcome(command, original ? 1 : 0);
    assert.equal(receipt.kind, 'host-control-only diagnostic');
    assert.equal(receipt.productAcceptance, false);
    assert.equal(receipt.mode, mode); assert.equal(receipt.hostFixture, fixture);
    hostHealth(receipt); assert.equal(receipt.counter, '1');
    assert.deepEqual(receipt.hostMetadata, original ? blank : owned);
    assert.equal(receipt.passed, !original);
    if (original) {
      let expected;
      try { assert.deepEqual(blank, owned); } catch (error) { expected = String(error); }
      assert.equal(typeof receipt.error, 'string');
      assert(receipt.error.startsWith(expected + '\n'), 'Only the exact blank-versus-host-owned assertion is expected');
      const frame = '    at ' + pathToFileURL(root + '/host-only-probe.mjs').href + ':' + assertionLine + ':';
      const firstFrame = receipt.error.slice(expected.length + 1).split('\n')[0];
      assert(firstFrame.startsWith(frame) && /^\d+$/.test(firstFrame.slice(frame.length)), 'Failure must be the pinned host assertion callsite');
    }
    return { matches: true, expectedProcessStatus: original ? 1 : 0, interpretation: 'Diagnostic hypothesis only; no source SDK or public-fixed acceptance' };
  } catch (error) { return { matches: false, reason: error.message }; }
}
export function successorPredicate(receipt, command) {
  try {
    processOutcome(command, 0);
    const fields = ['baseline', 'package', 'version', 'nuxt', 'launcherPid', 'errors', 'passed', 'initial', 'identityBefore', 'after', 'metadataErrorOverlays', 'hostMetadata', 'identityAfter', 'errorOverlays', 'noRestart'];
    assert.deepEqual(Object.keys(receipt).sort(), fields.sort(), 'Complete successor receipt schema');
    assert.equal(receipt.baseline, true); assert.equal(receipt.package, '@vizejs/nuxt');
    assert.equal(receipt.version, '0.843.0'); assert.equal(receipt.nuxt, '3.19.3');
    hostHealth(receipt); assert.equal(receipt.metadataErrorOverlays, 0);
    assert.deepEqual(receipt.initial, { counter: '1', clientMeta: 'meta-one', server: { status: 200, value: 'meta-one' } });
    assert.deepEqual(receipt.after, { clientMeta: 'meta-one', server: { status: 200, value: 'meta-one' } });
    assert.deepEqual(receipt.hostMetadata, owned); assert.equal(receipt.passed, false);
    return { matches: true, interpretation: 'Strict genuine-public negative baseline calibrated; public-fixed acceptance remains null' };
  } catch (error) { return { matches: false, reason: error.message }; }
}
