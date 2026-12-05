import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { coreCohorts, exactDependencies, nullPlanTemplate, validatePlan, validatePins, validateBetaSdkIdentity, validateBetaVersion } from './validate.mjs';
import { validateReleaseRun, validateProducer, validateRegistry } from '../qa-public-auth-three/validate.mjs';

const pins = JSON.parse(fs.readFileSync(new URL('./pins.json', import.meta.url), 'utf8'));
const candidate = 'c'.repeat(40), source = 'a'.repeat(40), head = 'b'.repeat(40), zip = 'd'.repeat(64);
const integrity = 'sha512-' + createHash('sha512').update('plain metadata unit fixture').digest('base64');
const inputs = { version: '0.999.0', candidate, source }; // Synthetic metadata, never an execution plan.
function validPlan() {
  const p = nullPlanTemplate(pins);
  Object.assign(p, inputs); Object.assign(p.release, { runId: '123', attempt: 1, workflowHead: head });
  p.release.artifacts.producerSource = { id: '45', name: 'release-producer-source-1', zipSha256: zip };
  p.release.artifacts.bindings = { id: '46', name: 'bindings-x86_64-unknown-linux-gnu', zipSha256: zip };
  for (const name of Object.keys(p.registryObservedIntegrity)) p.registryObservedIntegrity[name] = integrity;
  return p;
}
test('null template is non-executable and fixes all nine direct dependencies/eight cohorts', () => {
  const p = nullPlanTemplate(pins);
  assert.equal(p.version, null); assert.equal(p.candidate, null); assert.equal(p.source, null); assert.equal(p.release.runId, null);
  assert.equal(Object.keys(p.registryObservedIntegrity).length, 9); assert(Object.values(p.registryObservedIntegrity).every(value => value === null));
  assert.deepEqual(p.cohorts, coreCohorts); assert.equal(p.cohorts.length, 8);
  assert.throws(() => validatePlan(p, inputs, pins));
  const deps = exactDependencies(inputs.version, pins); assert.equal(deps.typescript, '7.1.0-beta'); assert.equal(deps['@typescript/typescript-linux-x64'], '7.1.0-beta');
  assert.equal(deps['@vue/compiler-ssr'], '3.5.45'); assert.equal(deps['@vue/server-renderer'], '3.5.45'); assert.equal(deps.lightningcss, '1.33.0');
});
test('core plan requires exact caller inputs, producer shapes and every observed direct SRI', () => {
  const p = validPlan(); assert.equal(validatePlan(p, inputs, pins), p);
  for (const change of [q => q.source = head, q => q.version = '0.999.1', q => q.repository = 'other/repository', q => q.profiles = ['other'], q => q.cohorts.pop(), q => q.cohorts[1] = q.cohorts[0], q => q.release.attempt = 0, q => q.release.artifacts.bindings.name = 'another-artifact', q => q.release.artifacts.producerSource.id = null, q => q.release.artifacts.bindings.zipSha256 = head]) {
    const changed = structuredClone(p); change(changed); assert.throws(() => validatePlan(changed, inputs, pins));
  }
  for (const name of Object.keys(p.registryObservedIntegrity)) {
    const changed = structuredClone(p); delete changed.registryObservedIntegrity[name]; assert.throws(() => validatePlan(changed, inputs, pins));
    const absent = structuredClone(p); absent.registryObservedIntegrity[name] = null; assert.throws(() => validatePlan(absent, inputs, pins));
  }
});
test('core plan remains compatible with unchanged official run/native producer validators', () => {
  const plan = validPlan();
  validateReleaseRun({ id: 123, repository: { full_name: plan.repository }, path: '.github/workflows/release.yml', head_branch: 'main', status: 'completed', conclusion: 'success', head_sha: head, run_attempt: 1 }, plan);
  validateProducer({ schema: 'vize.releaseProducerCandidate.v1', repository: plan.repository, runId: '123', runAttempt: 1, workflowHead: head, version: plan.version, candidateSha: candidate, producerSource: source, nativeManifestGitBlob: head, inventoryGitBlob: source },
    { schema: 'vize.nativeBuildReceipt.v1', source: candidate, releaseVersion: plan.version, rustTarget: 'x86_64-unknown-linux-gnu', nodeFile: 'vize-vitrine.linux-x64-gnu.node', bytes: 123, sha256: zip, nativeBuildToken: '1'.repeat(32) }, plan);
  const name = '@typescript/typescript-linux-x64', version = pins.betaSdk.version, tarball = 'https://registry.npmjs.org/@typescript/typescript-linux-x64/-/typescript-linux-x64-7.1.0-beta.tgz';
  validateRegistry({ name, version, dist: { tarball, integrity } }, { version, resolved: tarball, integrity }, name, version, plan.registryObservedIntegrity[name], candidate);
  assert.throws(() => validateRegistry({ name, version, dist: { tarball, integrity } }, { version, resolved: tarball, integrity }, name, version, 'sha512-' + 'A'.repeat(86) + '==', candidate));
});
test('core pins exclude stock and Go profiles and retain nine distinct source ancestors', () => {
  validatePins(pins); assert.equal(Object.keys(pins.requiredAncestors).length, 9);
  for (const change of [p => delete p.requiredAncestors.slotName14441, p => p.requiredAncestors.model14468 = p.requiredAncestors.css14457, p => p.stockSdkSha256 = zip, p => p.betaSdk.version = '7.0.2', p => p.betaSdk.sha256 = '4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4']) {
    const changed = structuredClone(pins); change(changed); assert.throws(() => validatePins(changed));
  }
});
function betaTopology() {
  const root = '/fresh-consumer', sdkPath = root + '/node_modules/@typescript/typescript-linux-x64/lib/tsc';
  const commandPath = root + '/node_modules/typescript/bin/tsc', dispatchPath = root + '/node_modules/typescript/lib/tsc.js';
  const sdk = { path: sdkPath, realpath: sdkPath, bytes: pins.betaSdk.bytes, sha256: pins.betaSdk.sha256, mode: 0o755 };
  const command = { path: root + '/node_modules/.bin/tsc', realpath: commandPath, bytes: 44, sha256: '1'.repeat(64), mode: 0o755 };
  const dispatcher = { path: dispatchPath, realpath: dispatchPath, bytes: 609, sha256: '2'.repeat(64), mode: 0o644 };
  const member = (relative, installed) => ({ member: 'package/' + relative, installed: structuredClone(installed) });
  return { root, sdk, command, topology: { dispatcher, typescriptManifest: { name: 'typescript', version: '7.1.0-beta', bin: { tsc: './bin/tsc' } },
    packages: { typescript: { version: '7.1.0-beta', installedMembers: [member('bin/tsc', command), member('lib/tsc.js', dispatcher)] },
      [pins.betaSdk.name]: { version: pins.betaSdk.version, installedMembers: [member('lib/tsc', sdk)] } },
    moduleResolution: { request: pins.betaSdk.name + '/lib/tsc', from: dispatchPath, supported: true, resolved: sdkPath, errorCode: null } } };
}
test('public tsc launcher and dispatcher match their own authenticated members independently of the pinned SDK', () => {
  const p = betaTopology(), check = q => validateBetaSdkIdentity(q.sdk, q.command, q.root, pins, q.topology); check(p);
  assert.notEqual(p.command.realpath, p.sdk.realpath);
  for (const mutate of [q => q.command.sha256 = zip, q => q.command.bytes++, q => q.command.realpath = '/outside/tsc', q => q.command.path += '-other', q => q.topology.typescriptManifest.bin.tsc = '../other', q => q.topology.dispatcher.sha256 = zip,
    q => q.topology.packages.typescript.installedMembers[0].installed.sha256 = zip, q => q.topology.packages.typescript.installedMembers.pop(), q => q.topology.dispatcher.realpath = '/foreign/tsc.js', q => q.topology.packages.typescript.installedMembers.push(q.topology.packages.typescript.installedMembers[0]),
    q => q.sdk.sha256 = zip, q => q.sdk.bytes--, q => q.sdk.mode = 0o644, q => q.sdk.realpath = '/fresh-consumer-other/tsc', q => q.topology.moduleResolution.resolved = '/foreign/tsc']) {
    const changed = structuredClone(p); mutate(changed); assert.throws(() => check(changed));
  }
  assert.throws(() => validateBetaSdkIdentity(p.sdk, p.command, p.root, pins));
});
test('normal module ancestry reports only a genuine declared exports boundary as unsupported', () => {
  const p = betaTopology(); p.topology.moduleResolution = { ...p.topology.moduleResolution, supported: false, resolved: null, errorCode: 'ERR_PACKAGE_PATH_NOT_EXPORTED' };
  validateBetaSdkIdentity(p.sdk, p.command, p.root, pins, p.topology);
  for (const change of [{ errorCode: 'MODULE_NOT_FOUND' }, { resolved: p.sdk.realpath }, { from: '/foreign/dispatcher.js' }, { request: 'other/lib/tsc' }]) {
    const changed = structuredClone(p); Object.assign(changed.topology.moduleResolution, change); assert.throws(() => validateBetaSdkIdentity(changed.sdk, changed.command, changed.root, pins, changed.topology));
  }
});
test('beta version is exact with successful quiet execution metadata', () => {
  const result = { status: 0, signal: null, error: null, stdout: 'Version 7.1.0-beta\n', stderr: '' }; validateBetaVersion(result, pins);
  for (const change of [{ status: 1 }, { signal: 'SIGTERM' }, { error: 'unavailable' }, { stdout: 'Version 7.0.2\n' }, { stdout: 'Version 7.1.0-dev\n' }, { stderr: 'unexpected' }]) assert.throws(() => validateBetaVersion({ ...result, ...change }, pins));
});
