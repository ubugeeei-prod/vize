import test from 'node:test';
import assert from 'node:assert/strict';
import { sha } from '../qa-public-auth-three/validate.mjs';
import { dependencySpec, profileIds } from './specs.mjs';
import { validateApplicationPlan, validateComposite } from './validate.mjs';
const inputs = { version: '0.1.0', candidate: 'a'.repeat(40), source: 'b'.repeat(40) };
const application = id => ({ schema: 'vize.publicApplicationConsumerCustodyPlan.v1', repository: 'ubugeeei-prod/vize', ...inputs, profile: id,
  release: { runId: '1', workflowHead: 'c'.repeat(40), attempt: 1, artifacts: { producerSource: { id: '2', name: 'release-producer-source-1', zipSha256: 'd'.repeat(64) }, bindings: { id: '3', name: 'bindings-x86_64-unknown-linux-gnu', zipSha256: 'e'.repeat(64) } } },
  registryObservedIntegrity: Object.fromEntries(Object.keys(dependencySpec(id, inputs.version)).map(name => [name, 'sha512-' + 'A'.repeat(86) + '=='])),
  custodyBoundary: 'Reviewed consumer plan; observed registry SRI is not a field asserted to exist in the official producer record' });
test('each closed application profile requires all direct observed SRIs and its exact target', () => {
  for (const id of ['props', 'nuxt3', 'nuxt4']) {
    const plan = application(id); assert.equal(validateApplicationPlan(plan, inputs, id), plan);
    const absent = structuredClone(plan); delete absent.registryObservedIntegrity.vue; assert.throws(() => validateApplicationPlan(absent, inputs, id));
    const wrong = structuredClone(plan); wrong.source = 'f'.repeat(40); assert.throws(() => validateApplicationPlan(wrong, inputs, id));
  }
});
test('composite binds exact child text/hash/target and complete five-profile inventory', () => {
  const child = JSON.stringify({ repository: 'ubugeeei-prod/vize', ...inputs });
  const plan = { schema: 'vize.publicCompositeConsumerPlan.v1', repository: 'ubugeeei-prod/vize', ...inputs, profiles: Object.fromEntries(profileIds.map(id => [id, { text: child, sha256: sha(child) }])) };
  assert.equal(validateComposite(plan, inputs), plan);
  const missing = structuredClone(plan); delete missing.profiles.nuxt3; assert.throws(() => validateComposite(missing, inputs));
  const changed = structuredClone(plan); changed.profiles.core.text += '\n'; assert.throws(() => validateComposite(changed, inputs));
});
test('null preparation target and unregistered application profile cannot execute', () => {
  assert.throws(() => validateApplicationPlan(application('props'), { version: null, candidate: null, source: null }, 'props'));
  assert.throws(() => dependencySpec('other', inputs.version));
});
