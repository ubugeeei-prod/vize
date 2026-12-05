import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const productNames = ['vize', '@vizejs/native', '@vizejs/native-linux-x64-gnu'];
export const profiles = ['node-wrapper-default702-call69', 'standalone-default702-completion10', 'standalone-go77dd-protocol7'];
export function frozenSourceArgument(id, plan) {
  if (id === profiles[0]) return null;
  if (id === profiles[1]) return { field: '--source', value: plan.candidate, semantic: 'authenticated-official-tag-commit' };
  assert.equal(id, profiles[2]);
  return { field: 'releaseSource', value: plan.candidate, semantic: 'authenticated-official-tag-commit' };
}
export function uniqueMember(rows, name) {
  const selected = rows.filter(r => !r.directory && (r.path === name || r.path.endsWith('/' + name)));
  assert.equal(selected.length, 1, `Exactly one unambiguous member ${name}`); return selected[0];
}
export function linuxX64Elf(bytes) {
  assert(bytes.length >= 64); assert.deepEqual([...bytes.subarray(0, 6)], [0x7f, 0x45, 0x4c, 0x46, 2, 1]);
  assert.equal(bytes.readUInt16LE(18), 62);
}
const fullSha = value => assert.match(value, /^[a-f0-9]{40}$/);
const digest = value => assert.match(value, /^[a-f0-9]{64}$/);
export function registryUrl(value) {
  const url = new URL(value);
  assert.equal(url.protocol, 'https:'); assert.equal(url.hostname, 'registry.npmjs.org');
  assert.equal(url.username, ''); assert.equal(url.password, ''); assert.equal(url.port, '');
  return value;
}
export function validatePlan(plan, inputs) {
  assert.deepEqual(Object.keys(plan).sort(), ['schema', 'repository', 'version', 'candidate', 'source', 'release', 'registryObservedIntegrity', 'profiles', 'custodyBoundary'].sort());
  assert.equal(plan.schema, 'vize.publicConsumerCustodyPlan.v1');
  assert.equal(plan.repository, 'ubugeeei-prod/vize');
  assert.match(inputs.version, /^\d+\.\d+\.\d+$/); fullSha(inputs.candidate); fullSha(inputs.source);
  for (const key of ['version', 'candidate', 'source']) assert.equal(plan[key], inputs[key]);
  assert.match(plan.release.runId, /^[1-9]\d*$/); fullSha(plan.release.workflowHead);
  assert(Number.isSafeInteger(plan.release.attempt) && plan.release.attempt > 0);
  for (const [key, name] of Object.entries({ producerSource: `release-producer-source-${plan.release.attempt}`, bindings: 'bindings-x86_64-unknown-linux-gnu' })) {
    const a = plan.release.artifacts[key]; assert.match(a.id, /^[1-9]\d*$/);
    assert.equal(a.name, name); digest(a.zipSha256);
  }
  assert.deepEqual(Object.keys(plan.registryObservedIntegrity).sort(), [...productNames].sort());
  for (const name of productNames) assert.match(plan.registryObservedIntegrity[name], /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert.deepEqual(plan.profiles, profiles);
  assert.equal(plan.custodyBoundary, 'Reviewed consumer plan; observed registry SRI is not a field asserted to exist in the official producer record');
  return plan;
}
export function validateSource(commit, comparisons, plan, ancestors) {
  assert.equal(commit.sha, plan.candidate);
  assert.deepEqual(commit.parents.map(p => p.sha), [plan.source]);
  assert.deepEqual(Object.keys(comparisons).sort(), Object.keys(ancestors).sort());
  for (const [name, ancestor] of Object.entries(ancestors)) {
    const c = comparisons[name]; assert.equal(c.base_commit.sha, ancestor);
    assert(['ahead', 'identical'].includes(c.status), `Required ancestor missing: ${name}`);
    assert.equal(c.behind_by, 0); assert.equal(c.merge_base_commit.sha, ancestor);
  }
}
export function validateTagReference(reference, annotations, plan) {
  assert.equal(reference?.ref, `refs/tags/v${plan.version}`);
  assert(Array.isArray(annotations) && annotations.length <= 8);
  let object = reference.object;
  const seen = new Set();
  for (const annotation of annotations) {
    assert.equal(object?.type, 'tag'); fullSha(object.sha);
    assert(!seen.has(object.sha), 'Repeated annotated tag'); seen.add(object.sha);
    assert.equal(annotation.sha, object.sha);
    object = annotation.object;
  }
  assert.equal(object?.type, 'commit'); fullSha(object.sha);
  assert.equal(object.sha, plan.candidate);
  return { reference: reference.ref, commit: object.sha, annotatedTagCount: annotations.length };
}
export function validateReleaseRun(run, plan) {
  assert.equal(String(run.id), plan.release.runId); assert.equal(run.repository.full_name, plan.repository);
  assert.equal(run.path, '.github/workflows/release.yml'); assert.equal(run.head_branch, 'main');
  assert.equal(run.status, 'completed'); assert.equal(run.conclusion, 'success');
  assert.equal(run.head_sha, plan.release.workflowHead);
  assert.equal(run.run_attempt, plan.release.attempt);
}
export function validateArtifact(a, expected, runId, head) {
  assert.equal(String(a.id), String(expected.id)); assert.equal(a.name, expected.name);
  assert.equal(a.expired, false); assert.equal(a.digest, 'sha256:' + expected.zipSha256);
  assert.equal(a.workflow_run.id, Number(runId)); assert.equal(a.workflow_run.head_sha, head);
  assert.equal(a.workflow_run.repository_id, 1123610216);
  assert.equal(a.workflow_run.head_repository_id, 1123610216);
  assert(Number.isSafeInteger(a.size_in_bytes) && a.size_in_bytes > 0);
}
export function validateProducer(p, nativeReceipt, plan) {
  assert.equal(p.schema, 'vize.releaseProducerCandidate.v1'); assert.equal(p.repository, plan.repository);
  assert.equal(p.runId, plan.release.runId); assert.equal(p.runAttempt, plan.release.attempt);
  assert.equal(p.workflowHead, plan.release.workflowHead); assert.equal(p.version, plan.version);
  assert.equal(p.candidateSha, plan.candidate); assert.equal(p.producerSource, plan.source);
  fullSha(p.nativeManifestGitBlob); fullSha(p.inventoryGitBlob);
  assert.equal(nativeReceipt.schema, 'vize.nativeBuildReceipt.v1');
  assert.equal(nativeReceipt.source, plan.candidate); assert.equal(nativeReceipt.releaseVersion, plan.version);
  assert.equal(nativeReceipt.rustTarget, 'x86_64-unknown-linux-gnu');
  assert.equal(nativeReceipt.nodeFile, 'vize-vitrine.linux-x64-gnu.node');
  assert.match(nativeReceipt.nativeBuildToken, /^[a-f0-9]{32}$/); digest(nativeReceipt.sha256);
  assert(Number.isSafeInteger(nativeReceipt.bytes) && nativeReceipt.bytes > 0);
}
export function validateRegistry(metadata, lockEntry, name, version, expectedIntegrity, candidate) {
  assert.equal(metadata.name, name); assert.equal(metadata.version, version);
  assert.equal(lockEntry.version, version); assert.equal(lockEntry.link, undefined);
  assert.match(lockEntry.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert.equal(metadata.dist.integrity, lockEntry.integrity);
  if (expectedIntegrity) assert.equal(metadata.dist.integrity, expectedIntegrity);
  registryUrl(metadata.dist.tarball); registryUrl(lockEntry.resolved);
  assert.equal(metadata.dist.tarball, lockEntry.resolved);
  if (metadata.gitHead !== undefined) assert.equal(metadata.gitHead, candidate);
}
export function verifySri(bytes, integrity) {
  assert.match(integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), integrity);
}
export function validateLibraries(libs, actual, pins) {
  assert.equal(libs.schema, 'vize.qualified-go-libraries.v1'); assert.equal(libs.upstream, pins.upstream);
  assert.equal(libs.nativeSha256, pins.nativeSha256); assert.equal(libs.files.length, pins.libraryCount);
  assert.deepEqual(libs.files.map(r => r.file), Object.keys(actual).sort());
  for (const row of libs.files) {
    assert.match(row.file, /^lib[a-zA-Z0-9_.-]*\.d\.ts$/);
    digest(row.sha256); assert.equal(actual[row.file].sha256, row.sha256);
    assert(actual[row.file].bytes > 0);
  }
}
export function validatePriorGo(reference, pins) {
  assert.equal(reference.schema, 'vize.public-three.prior-go-qualification-reference.v1');
  assert.equal(reference.originalReceiptSha256, 'be4f0724c7767f7725571590473524c09eba64daf2cd088afc7e34301d6d7079');
  assert.equal(reference.producerRun, pins.runId); assert.equal(reference.producerHead, pins.head); assert.equal(reference.qualified, true);
  const expectedSource = { commit: pins.upstream, tree: pins.tree, status: '', remote: 'https://github.com/microsoft/TypeScript' };
  assert.deepEqual(reference.sourceBefore, expectedSource); assert.deepEqual(reference.sourceAfter, expectedSource);
  assert.deepEqual(reference.toolchain, { GOVERSION: 'go1.26.6', GOOS: 'linux', GOARCH: 'amd64', GOAMD64: 'v1', CGO_ENABLED: '1', GOFLAGS: '', GOTOOLCHAIN: 'local' });
  assert.deepEqual(reference.recipe.command, ['go', 'build', '-tags=noembed', '-trimpath', '-o', '${RUNNER_TEMP}/tsgo', './cmd/tsc']);
  assert.equal(reference.recipe.adjacentLibraries, 'cp internal/bundled/libs/*.d.ts "$RUNNER_TEMP/"');
  assert.equal(reference.recipe.fallbackAllowed, false);
  assert.equal(reference.all108SourceBuildCopyProviderLibraryHashesMatch, true);
  assert.equal(reference.binarySha256, pins.nativeSha256); assert.equal(reference.libraryReceiptSha256, pins.libraryReceiptSha256);
}
export function validateProfile(row, auth) {
  assert(profiles.includes(row.id)); assert.equal(row.authReceiptSha256, auth.sha256);
  assert.equal(row.version, auth.version); assert.equal(row.source, auth.source);
  assert.equal(row.candidate, auth.candidate);
  assert.equal(row.soleParent, auth.source);
  assert.deepEqual(row.frozenSourceArgument, frozenSourceArgument(row.id, auth));
  assert.equal(row.process.status, 0); assert.equal(row.process.signal, null); assert.equal(row.process.error, null);
  assert.equal(row.vizeProvider, row.id === profiles[0] ? 'public-node-wrapper+napi' : 'public-platform-root-rust');
  assert.equal(row.sdkProvider, row.id === profiles[2] ? 'qualified-go77dd' : 'public-default7.0.2');
  assert.equal(row.accepted, true);
}
