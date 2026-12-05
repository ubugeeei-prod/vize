import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { validatePlan, validateSource, validateTagReference, validateReleaseRun, validateArtifact, validateProducer, validateRegistry, verifySri, validateLibraries, validatePriorGo, validateProfile, frozenSourceArgument, uniqueMember, linuxX64Elf, productNames, profiles } from './validate.mjs';
import fs from 'node:fs';
import { cleanEnv } from './io.mjs';

const candidate = 'c'.repeat(40), source = 'a'.repeat(40), head = 'b'.repeat(40), zipSha = 'd'.repeat(64);
const integrity = 'sha512-' + createHash('sha512').update('real archive fixture').digest('base64');
const plan = { schema: 'vize.publicConsumerCustodyPlan.v1', repository: 'ubugeeei-prod/vize', version: '0.999.0', candidate, source,
  release: { runId: '123', attempt: 1, workflowHead: head, artifacts: { producerSource: { id: '45', name: 'release-producer-source-1', zipSha256: zipSha }, bindings: { id: '46', name: 'bindings-x86_64-unknown-linux-gnu', zipSha256: zipSha } } },
  registryObservedIntegrity: Object.fromEntries(productNames.map(n => [n, integrity])), profiles,
  custodyBoundary: 'Reviewed consumer plan; observed registry SRI is not a field asserted to exist in the official producer record' };
const clone = value => structuredClone(value);
const inputs = { version: plan.version, candidate, source };
test('every npm/product/SDK child rejects credential and inherited provider overrides', () => {
  const env = cleanEnv({ GH_TOKEN: 'test-only-sentinel', GITHUB_TOKEN: 'test-only-sentinel', NPM_TOKEN: 'test-only-sentinel', NODE_AUTH_TOKEN: 'test-only-sentinel', npm_config__authToken: 'test-only-sentinel', CORSA_PATH: '/unowned/provider', TSGO_PATH: '/unowned/provider', TSRS_EXECUTABLE: '/unowned/provider', VIZE_TEST_NATIVE_PATH: '/unowned/provider', PATH: '/explicit/node-and-npm' });
  assert.deepEqual(Object.keys(env).filter(k => /^(GH_TOKEN|GITHUB_TOKEN|NPM_TOKEN|NODE_AUTH_TOKEN|npm_config__authToken|CORSA_PATH|TSGO_PATH|TSRS_EXECUTABLE|VIZE_TEST_NATIVE_PATH)$/.test(k)), []);
  assert.equal(env.PATH, '/explicit/node-and-npm');
});
test('reviewed consumer plan binds all explicit inputs and three separate profiles', () => {
  assert.deepEqual(validatePlan(clone(plan), inputs), plan);
  for (const mutate of [p => p.source = head, p => p.candidate = source, p => p.version += '-dev', p => p.release.attempt = 0, p => p.profiles[2] = p.profiles[0], p => delete p.registryObservedIntegrity.vize]) {
    const altered = clone(plan); mutate(altered); assert.throws(() => validatePlan(altered, inputs));
  }
});
test('source ancestry must include every required merge in the exact sole-parent source', () => {
  const ancestors = { a: '1'.repeat(40), b: '2'.repeat(40) };
  const comparisons = Object.fromEntries(Object.entries(ancestors).map(([key, sha]) => [key, { base_commit: { sha }, merge_base_commit: { sha }, status: 'ahead', behind_by: 0 }]));
  const commit = { sha: candidate, parents: [{ sha: source }] };
  validateSource(commit, comparisons, plan, ancestors);
  for (const change of [c => c.a.status = 'diverged', c => c.a.behind_by = 1, c => c.b.merge_base_commit.sha = source, c => delete c.b]) {
    const c = clone(comparisons); change(c); assert.throws(() => validateSource(commit, c, plan, ancestors));
  }
  assert.throws(() => validateSource({ ...commit, parents: [{ sha: source }, { sha: head }] }, comparisons, plan, ancestors));
  assert.throws(() => validateSource({ ...commit, sha: source }, comparisons, plan, ancestors));
});
test('an explicit public tag must resolve through exact annotations to the candidate', () => {
  const reference = { ref: `refs/tags/v${plan.version}`, object: { type: 'commit', sha: candidate } };
  assert.deepEqual(validateTagReference(reference, [], plan), { reference: reference.ref, commit: candidate, annotatedTagCount: 0 });
  const annotated = { ...reference, object: { type: 'tag', sha: head } };
  const annotation = { sha: head, object: reference.object };
  assert.equal(validateTagReference(annotated, [annotation], plan).commit, candidate);
  for (const invalid of [undefined, { ...reference, ref: `refs/heads/v${plan.version}` }, { ...reference, object: { type: 'commit', sha: source } }, { ...reference, object: { type: 'blob', sha: candidate } }]) {
    assert.throws(() => validateTagReference(invalid, [], plan));
  }
  assert.throws(() => validateTagReference(annotated, [], plan));
  assert.throws(() => validateTagReference(annotated, [{ ...annotation, sha: source }], plan));
  assert.throws(() => validateTagReference(annotated, [{ sha: head, object: { type: 'tag', sha: head } }, annotation], plan));
});
test('official release and artifact must belong to exact successful main workflow/run/head', () => {
  const run = { id: 123, repository: { full_name: plan.repository }, path: '.github/workflows/release.yml', head_branch: 'main', status: 'completed', conclusion: 'success', head_sha: head, run_attempt: 1 };
  validateReleaseRun(run, plan);
  for (const changes of [{ path: '.github/workflows/06-native-smoke.yml' }, { conclusion: 'failure' }, { head_sha: candidate }, { run_attempt: 2 }]) assert.throws(() => validateReleaseRun({ ...run, ...changes }, plan));
  const artifact = { id: 45, name: 'release-producer-source-1', expired: false, digest: 'sha256:' + zipSha, size_in_bytes: 123, workflow_run: { id: 123, head_sha: head, repository_id: 1123610216, head_repository_id: 1123610216 } };
  validateArtifact(artifact, plan.release.artifacts.producerSource, '123', head);
  for (const changes of [{ id: 46 }, { expired: true }, { digest: 'sha256:' + 'e'.repeat(64) }, { workflow_run: { ...artifact.workflow_run, head_sha: candidate } }]) assert.throws(() => validateArtifact({ ...artifact, ...changes }, plan.release.artifacts.producerSource, '123', head));
});
test('actual producer schemas bind source checkout, image version, and build token', () => {
  const p = { schema: 'vize.releaseProducerCandidate.v1', repository: plan.repository, runId: '123', runAttempt: 1, workflowHead: head, version: plan.version, candidateSha: candidate, producerSource: source, nativeManifestGitBlob: head, inventoryGitBlob: source };
  const native = { schema: 'vize.nativeBuildReceipt.v1', source: candidate, releaseVersion: plan.version, rustTarget: 'x86_64-unknown-linux-gnu', nodeFile: 'vize-vitrine.linux-x64-gnu.node', bytes: 123, sha256: zipSha, nativeBuildToken: '1'.repeat(32) };
  validateProducer(p, native, plan);
  assert.throws(() => validateProducer({ ...p, producerSource: candidate }, native, plan));
  for (const changes of [{ source }, { rustTarget: 'aarch64-apple-darwin' }, { nativeBuildToken: 'missing' }, { bytes: 0 }]) assert.throws(() => validateProducer(p, { ...native, ...changes }, plan));
});
test('normal published v0.845 native receipt requires the exact declared image basename', () => {
  // Exact ordinary official receipt, artifact15943220043; no archive construction or execution.
  const raw = "{\n  \"schema\": \"vize.nativeBuildReceipt.v1\",\n  \"source\": \"67046ed5fde97580e81ed644178d4fde7028df7d\",\n  \"releaseVersion\": \"0.845.0\",\n  \"rustTarget\": \"x86_64-unknown-linux-gnu\",\n  \"nodeFile\": \"vize-vitrine.linux-x64-gnu.node\",\n  \"bytes\": 79587296,\n  \"sha256\": \"1d19baf4ab99a40503c481b4836d9c70aaecce5cbb699ed602091c05c2fac7de\",\n  \"nativeBuildToken\": \"ea514b01d1eb36b7999404d0bde3e64e\"\n}\n";
  assert.equal(Buffer.byteLength(raw), 384);
  assert.equal(createHash('sha256').update(raw).digest('hex'), '228dbd6687adaef30a961d01ccb4deb7a415f69a41f7aa4f3d0b0acab7280342');
  const native = JSON.parse(raw);
  const producer = {"schema":"vize.releaseProducerCandidate.v1","repository":"ubugeeei-prod/vize","runId":"47542878119","runAttempt":1,"workflowHead":"839f125761654b5c9a80450f39303d1e350f6846","version":"0.845.0","candidateSha":"67046ed5fde97580e81ed644178d4fde7028df7d","producerSource":"839f125761654b5c9a80450f39303d1e350f6846","nativeManifestGitBlob":"6bb6f048d4a249c29855cfe16052e916107f0225","inventoryGitBlob":"2a2767399c0971ef2b0138d3298214b8fef7b0c4"};
  const actualPlan = { repository: 'ubugeeei-prod/vize', version: '0.845.0', candidate: '67046ed5fde97580e81ed644178d4fde7028df7d', source: '839f125761654b5c9a80450f39303d1e350f6846', release: { runId: '47542878119', attempt: 1, workflowHead: '839f125761654b5c9a80450f39303d1e350f6846' } };
  validateProducer(producer, native, actualPlan);
  assert.throws(() => validateProducer(producer, { ...native, nodeFile: 'vize-native.linux-x64-gnu.node' }, actualPlan));
});
test('registry lock/SRI custody rejects tampering and unowned or linked providers; absent gitHead stays absent', () => {
  const tarball = 'https://registry.npmjs.org/vize/-/vize-0.999.0.tgz';
  const meta = { name: 'vize', version: plan.version, dist: { tarball, integrity } };
  const lock = { version: plan.version, integrity, resolved: tarball };
  validateRegistry(meta, lock, 'vize', plan.version, integrity, candidate);
  validateRegistry({ ...meta, gitHead: candidate }, lock, 'vize', plan.version, integrity, candidate);
  assert.throws(() => validateRegistry({ ...meta, gitHead: source }, lock, 'vize', plan.version, integrity, candidate));
  for (const changes of [{ link: true }, { resolved: 'file:../local' }, { resolved: tarball.replace('registry.npmjs.org', 'example.invalid') }, { integrity: 'sha512-' + 'A'.repeat(86) + '==' }]) assert.throws(() => validateRegistry(meta, { ...lock, ...changes }, 'vize', plan.version, integrity, candidate));
  verifySri(Buffer.from('real archive fixture'), integrity);
  assert.throws(() => verifySri(Buffer.from('real archive fixturf'), integrity));
});
test('missing/ambiguous member and a Node wrapper cannot qualify as platform-root Linux Rust executable', () => {
  assert.deepEqual(uniqueMember([{ path: 'cli/vize-linux-x64-gnu', directory: false }], 'vize-linux-x64-gnu'), { path: 'cli/vize-linux-x64-gnu', directory: false });
  assert.throws(() => uniqueMember([], 'vize'));
  assert.throws(() => uniqueMember([{ path: 'a/vize', directory: false }, { path: 'b/vize', directory: false }], 'vize'));
  const elf = Buffer.alloc(64); elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1]); elf.writeUInt16LE(62, 18); linuxX64Elf(elf);
  assert.throws(() => linuxX64Elf(Buffer.from('#!/usr/bin/env node\n' + 'x'.repeat(80))));
  const foreign = Buffer.from(elf); foreign.writeUInt16LE(183, 18); assert.throws(() => linuxX64Elf(foreign));
});
test('all108 exact library identities are required, not just standard filenames', () => {
  const names = Array.from({ length: 108 }, (_, i) => `lib.${String(i).padStart(3, '0')}.d.ts`);
  const pins = { upstream: candidate, nativeSha256: zipSha, libraryCount: 108 };
  const libs = { schema: 'vize.qualified-go-libraries.v1', upstream: candidate, nativeSha256: zipSha, files: names.map(file => ({ file, sha256: zipSha })) };
  const actual = Object.fromEntries(names.map(n => [n, { sha256: zipSha, bytes: 100 }])); validateLibraries(libs, actual, pins);
  assert.throws(() => validateLibraries({ ...libs, files: libs.files.slice(1) }, actual, pins));
  assert.throws(() => validateLibraries(libs, { ...actual, [names[77]]: { sha256: 'f'.repeat(64), bytes: 100 } }, pins));
  assert.throws(() => validateLibraries(libs, { ...actual, 'lib.unowned.d.ts': { sha256: zipSha, bytes: 100 } }, pins));
});
test('prior Go source qualification cannot silently become a different tree, dirty build, toolchain, or embedding recipe', () => {
  const reference = JSON.parse(fs.readFileSync(new URL('./prior-go-qualification-reference.json', import.meta.url)));
  const pins = JSON.parse(fs.readFileSync(new URL('./pins.json', import.meta.url))).go;
  validatePriorGo(reference, pins);
  for (const mutate of [r => r.sourceBefore.status = ' M source', r => r.sourceAfter.tree = candidate, r => r.toolchain.GOVERSION = 'go1.27.0', r => r.recipe.command.splice(2, 1), r => r.recipe.fallbackAllowed = true, r => r.originalReceiptSha256 = zipSha]) {
    const changed = clone(reference); mutate(changed); assert.throws(() => validatePriorGo(changed, pins));
  }
});
test('profile identities and receipt hashes prevent credit crossing default702/Go77dd or Node/standalone boundaries', () => {
  const auth = { version: plan.version, source, candidate, sha256: zipSha };
  for (const [index, id] of profiles.entries()) {
    const row = { id, authReceiptSha256: zipSha, version: plan.version, source, candidate, soleParent: source, frozenSourceArgument: frozenSourceArgument(id, plan), process: { status: 0, signal: null, error: null }, vizeProvider: index === 0 ? 'public-node-wrapper+napi' : 'public-platform-root-rust', sdkProvider: index === 2 ? 'qualified-go77dd' : 'public-default7.0.2', accepted: true };
    validateProfile(row, auth);
    for (const changes of [{ authReceiptSha256: 'f'.repeat(64) }, { accepted: false }, { source: head }, { candidate: source }, { frozenSourceArgument: { field: '--source', value: source, semantic: 'wrong-source-tag-binding' } }, { process: { status: 1, signal: null, error: null } }, { sdkProvider: index === 2 ? 'public-default7.0.2' : 'qualified-go77dd' }, { vizeProvider: index === 0 ? 'public-platform-root-rust' : 'public-node-wrapper+napi' }]) assert.throws(() => validateProfile({ ...row, ...changes }, auth));
  }
  assert.deepEqual(frozenSourceArgument(profiles[1], plan), { field: '--source', value: candidate, semantic: 'authenticated-official-tag-commit' });
  assert.deepEqual(frozenSourceArgument(profiles[2], plan), { field: 'releaseSource', value: candidate, semantic: 'authenticated-official-tag-commit' });
});
