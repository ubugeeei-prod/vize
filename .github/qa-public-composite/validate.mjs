import assert from 'node:assert/strict';
import { sha } from '../qa-public-auth-three/validate.mjs';
import { profileIds, dependencySpec } from './specs.mjs';
const target = (plan, inputs) => {
  assert.equal(plan.repository, 'ubugeeei-prod/vize');
  assert.match(inputs.version, /^\d+\.\d+\.\d+$/);
  for (const key of ['candidate', 'source']) assert.match(inputs[key], /^[a-f0-9]{40}$/);
  for (const key of ['version', 'candidate', 'source']) assert.equal(plan[key], inputs[key]);
};
export function validateComposite(plan, inputs) {
  assert.deepEqual(Object.keys(plan).sort(), ['schema', 'repository', 'version', 'candidate', 'source', 'profiles'].sort());
  assert.equal(plan.schema, 'vize.publicCompositeConsumerPlan.v1'); target(plan, inputs);
  assert.deepEqual(Object.keys(plan.profiles).sort(), [...profileIds].sort());
  for (const id of profileIds) {
    const row = plan.profiles[id]; assert.deepEqual(Object.keys(row).sort(), ['sha256', 'text']);
    assert.equal(typeof row.text, 'string'); assert.match(row.sha256, /^[a-f0-9]{64}$/); assert.equal(sha(row.text), row.sha256);
    const child = JSON.parse(row.text); target(child, inputs);
  }
  return plan;
}
export function validateApplicationPlan(plan, inputs, id) {
  assert(['props', 'nuxt3', 'nuxt4'].includes(id)); target(plan, inputs);
  assert.deepEqual(Object.keys(plan).sort(), ['schema', 'repository', 'version', 'candidate', 'source', 'release', 'registryObservedIntegrity', 'profile', 'custodyBoundary'].sort());
  assert.equal(plan.schema, 'vize.publicApplicationConsumerCustodyPlan.v1'); assert.equal(plan.profile, id);
  assert.match(plan.release.runId, /^[1-9]\d*$/); assert.match(plan.release.workflowHead, /^[a-f0-9]{40}$/);
  assert(Number.isSafeInteger(plan.release.attempt) && plan.release.attempt > 0);
  for (const [key, name] of Object.entries({ producerSource: `release-producer-source-${plan.release.attempt}`, bindings: 'bindings-x86_64-unknown-linux-gnu' })) {
    const artifact = plan.release.artifacts[key]; assert.match(artifact.id, /^[1-9]\d*$/); assert.equal(artifact.name, name); assert.match(artifact.zipSha256, /^[a-f0-9]{64}$/);
  }
  const dependencies = dependencySpec(id, plan.version);
  assert.deepEqual(Object.keys(plan.registryObservedIntegrity).sort(), Object.keys(dependencies).sort());
  for (const integrity of Object.values(plan.registryObservedIntegrity)) assert.match(integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert.equal(plan.custodyBoundary, 'Reviewed consumer plan; observed registry SRI is not a field asserted to exist in the official producer record');
  return plan;
}
