import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateBetaCommandTopology } from './payload/auth.mjs';

const defaultPins = JSON.parse(fs.readFileSync(new URL('./pins.json', import.meta.url), 'utf8'));
export const productNames = ['vize', '@vizejs/native', '@vizejs/native-linux-x64-gnu'];
export const coreCohorts = ['linter-review-14435', 'linter-props-14448', 'linter-arrow-14462', 'linter-cjs-14463', 'compiler-singleton-model', 'formatter-css-14457', 'mapper-required-14436', 'mapper-name-14441'];
export const custodyBoundary = 'Reviewed core consumer plan; observed registry SRI is not a field asserted to exist in the official producer record';
const fullSha = value => assert.match(value, /^[a-f0-9]{40}$/);
const digest = value => assert.match(value, /^[a-f0-9]{64}$/);
const sri = value => assert.match(value, /^sha512-[A-Za-z0-9+/]{86}==$/);
const keys = (value, expected) => assert.deepEqual(Object.keys(value).sort(), [...expected].sort());

export function exactDependencies(version, pins = defaultPins) {
  return { ...Object.fromEntries(productNames.map(name => [name, version])), ...pins.fixedDependencyVersions };
}
export function validatePins(pins = defaultPins) {
  keys(pins, ['schema', 'state', 'requiredAncestors', 'betaSdk', 'fixedDependencyVersions', 'payloadReference', 'betaProfileBoundary']);
  assert.equal(pins.schema, 'vize.public-core.pins.v1');
  keys(pins.requiredAncestors, ['linter14435', 'props14448', 'arrow14462', 'cjs14463', 'singleton14460', 'model14468', 'css14457', 'required14436', 'slotName14441']);
  assert.equal(Object.keys(pins.requiredAncestors).length, 9); assert.equal(new Set(Object.values(pins.requiredAncestors)).size, 9);
  for (const value of Object.values(pins.requiredAncestors)) fullSha(value);
  assert.deepEqual(pins.fixedDependencyVersions, { vue: '3.5.45', '@vue/compiler-ssr': '3.5.45', '@vue/server-renderer': '3.5.45', typescript: '7.1.0-beta', '@typescript/typescript-linux-x64': '7.1.0-beta', lightningcss: '1.33.0' });
  assert.equal(pins.betaSdk.name, '@typescript/typescript-linux-x64'); assert.equal(pins.betaSdk.version, '7.1.0-beta');
  assert.equal(pins.betaSdk.relativeExecutable, 'lib/tsc'); assert.equal(pins.betaSdk.bytes, 24522912);
  assert.equal(pins.betaSdk.sha256, 'a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70');
  assert.equal(pins.betaSdk.mode, 0o755); assert.equal(pins.betaSdk.versionOutput, 'Version 7.1.0-beta\n');
  return pins;
}
export function validatePlan(plan, inputs, pins = defaultPins) {
  validatePins(pins);
  keys(plan, ['schema', 'repository', 'version', 'candidate', 'source', 'release', 'registryObservedIntegrity', 'cohorts', 'custodyBoundary']);
  assert.equal(plan.schema, 'vize.publicCoreConsumerCustodyPlan.v1'); assert.equal(plan.repository, 'ubugeeei-prod/vize');
  assert.match(inputs.version, /^\d+\.\d+\.\d+$/); fullSha(inputs.candidate); fullSha(inputs.source);
  for (const key of ['version', 'candidate', 'source']) assert.equal(plan[key], inputs[key]);
  keys(plan.release, ['runId', 'attempt', 'workflowHead', 'artifacts']);
  assert.match(plan.release.runId, /^[1-9]\d*$/); fullSha(plan.release.workflowHead);
  assert(Number.isSafeInteger(plan.release.attempt) && plan.release.attempt > 0);
  keys(plan.release.artifacts, ['producerSource', 'bindings']);
  for (const [key, name] of Object.entries({ producerSource: `release-producer-source-${plan.release.attempt}`, bindings: 'bindings-x86_64-unknown-linux-gnu' })) {
    const artifact = plan.release.artifacts[key]; keys(artifact, ['id', 'name', 'zipSha256']);
    assert.match(artifact.id, /^[1-9]\d*$/); assert.equal(artifact.name, name); digest(artifact.zipSha256);
  }
  keys(plan.registryObservedIntegrity, Object.keys(exactDependencies(plan.version, pins)));
  for (const integrity of Object.values(plan.registryObservedIntegrity)) sri(integrity);
  assert.deepEqual(plan.cohorts, coreCohorts); assert.equal(plan.custodyBoundary, custodyBoundary);
  return plan;
}
export function nullPlanTemplate(pins = defaultPins) {
  validatePins(pins);
  return { schema: 'vize.publicCoreConsumerCustodyPlan.v1', repository: 'ubugeeei-prod/vize', version: null, candidate: null, source: null,
    release: { runId: null, attempt: null, workflowHead: null, artifacts: {
      producerSource: { id: null, name: null, zipSha256: null },
      bindings: { id: null, name: 'bindings-x86_64-unknown-linux-gnu', zipSha256: null },
    } }, registryObservedIntegrity: Object.fromEntries(Object.keys(exactDependencies(null, pins)).map(name => [name, null])),
    cohorts: [...coreCohorts], custodyBoundary };
}
export function validateBetaSdkIdentity(sdk, command, root, pins = defaultPins, topology) {
  validatePins(pins);
  assert(topology, 'Authenticated command and dispatcher package members are mandatory');
  assert(path.isAbsolute(root) && root === path.resolve(root));
  return validateBetaCommandTopology({ ...topology, root, sdk, command });
}
export function validateBetaVersion(result, pins = defaultPins) {
  validatePins(pins);
  assert.equal(result.status, 0); assert.equal(result.signal, null); assert.equal(result.error, null);
  assert.equal(result.stdout, pins.betaSdk.versionOutput); assert.equal(result.stderr, '');
}
