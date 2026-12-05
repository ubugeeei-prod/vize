import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { cleanEnv, command, success, identity, read, save } from './io.mjs';
import { sha, profiles, frozenSourceArgument, validatePlan, validateProfile } from './validate.mjs';
import { authenticateSource } from './source.mjs';
import { installAndAuthenticate } from './install.mjs';
import { authenticateGo } from './go-provider.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
assert(process.env.RUNNER_TEMP && process.env.GITHUB_ACTIONS === 'true', 'Hosted-only execution');
const runnerTemp = fs.realpathSync(process.env.RUNNER_TEMP);
const evidence = path.join(runnerTemp, 'public-three-profile-evidence'), metadata = path.join(runnerTemp, 'public-three-profile-metadata');
fs.mkdirSync(evidence); fs.mkdirSync(metadata);
const rows = [];
const archiveControls = [
  'archive_test.ArchiveControls.test_exact_regular_archive_bytes_and_modes',
  'archive_test.ArchiveControls.test_paths_are_canonical_and_cannot_escape',
  'archive_test.ArchiveControls.test_regular_zip_and_oversized_tar',
  'archive_test.ArchiveControls.test_zip_source_name_cannot_differ_from_interpreted_name',
];
const archiveScope = { selection: archiveControls, groups: 4, execution: 'pending', scope: 'Existing regular archive positives and plain metadata/path checks only; other archive-construction groups and prior filename sample are not invoked.' };
const authority = { schema: 'vize.public-three.authority.v1', state: 'initialized', node: process.version, platform: process.platform, arch: process.arch, os: os.release(), image: process.env.ImageVersion, runner: process.env.RUNNER_NAME, github: { repository: process.env.GITHUB_REPOSITORY, ref: process.env.GITHUB_REF, head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT }, archiveValidation: archiveScope, productBuilt: false, sourceFullQualification: null, officialCutAuthorization: null, publicFixedAcceptance: null };
save(path.join(evidence, 'authority.json'), authority);
let authenticated, go, authIdentity;
try {
  assert.equal(process.version, 'v24.14.0'); assert.equal(process.platform, 'linux'); assert.equal(process.arch, 'x64');
  assert.equal(process.env.GITHUB_REPOSITORY, 'ubugeeei-prod/vize');
  const manifest = read(path.join(scripts, 'manifest.json'));
  authority.payloadManifestSha256 = identity(path.join(scripts, 'manifest.json')).sha256;
  for (const file of manifest.files) { const bytes = fs.readFileSync(path.join(scripts, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(sha(bytes), file.sha256); }
  fs.cpSync(scripts, path.join(evidence, 'payload'), { recursive: true });
  success(command(evidence, 'pure-validator-controls', process.execPath, ['--test', path.join(scripts, 'validate.test.mjs')]));
  archiveScope.execution = 'attempted';
  success(command(evidence, 'pure-archive-controls', 'python3', ['-B', '-m', 'unittest', ...archiveControls], { cwd: scripts }));
  archiveScope.execution = 'passed';
  success(command(evidence, 'frozen-transport-controls', process.execPath, ['--test', path.join(scripts, 'frozen/completion/transport.test.mjs')]));
  success(command(evidence, 'frozen-call69-controls', process.execPath, [path.join(scripts, 'frozen/call69/run.mjs'), '--self-check']));
  success(command(evidence, 'frozen-protocol7-parser', process.execPath, [path.join(scripts, 'frozen/protocol7/verify.mjs'), '--parser-check']));
  const rawPlan = process.env.PUBLIC_CUSTODY_PLAN; assert.equal(sha(rawPlan), process.env.PUBLIC_CUSTODY_PLAN_SHA256);
  const plan = validatePlan(JSON.parse(rawPlan), { version: process.env.PUBLIC_VERSION, candidate: process.env.RELEASE_CANDIDATE, source: process.env.RELEASE_SOURCE });
  authority.version = plan.version; authority.source = plan.source; authority.candidate = plan.candidate;
  authority.sourceLspPackBoundary = 'Frozen completion10/owning71 source148 scope is not whole150 qualification for external14488/merge722f. Source Full150 and native-issued64 remain separate evidence.';
  authority.nuxtAcceptanceBoundary = 'These three profiles do not accept Nuxt foreign-loader14493 or the unfinished strict Nuxt cohort.';
  save(path.join(evidence, 'reviewed-consumer-custody-plan.json'), rawPlan);
  const pins = read(path.join(scripts, 'pins.json'));
  const source = await authenticateSource(scripts, evidence, plan, pins);
  authority.soleParent = source.soleParent;
  const root = fs.mkdtempSync(path.join(runnerTemp, 'public-three-fresh-consumer-'));
  authenticated = await installAndAuthenticate(scripts, evidence, root, plan, pins, source);
  const authFile = path.join(evidence, 'public-artifact-authentication.json');
  save(authFile, { schema: 'vize.public-artifact-authentication.v1', authAccepted: true, version: plan.version, candidate: plan.candidate, source: plan.source, planSha256: sha(rawPlan), sourceAuthentication: source, installedAuthentication: authenticated, productBuilt: false, scope: 'Public npm custody only; no behavior acceptance implied.' });
  authIdentity = identity(authFile);
  // A Go transport failure blocks only its own profile; the standard-provider profiles still run.
  try { go = await authenticateGo(scripts, evidence, pins); }
  catch (error) { save(path.join(evidence, 'go-provider-error.json'), { message: error.message, stack: error.stack, qualified: false }); }
  for (const id of profiles) {
    const directory = path.join(evidence, id); fs.mkdirSync(directory);
    const row = { id, version: plan.version, source: plan.source, candidate: plan.candidate, soleParent: source.soleParent, frozenSourceArgument: frozenSourceArgument(id, plan), sourceLspPackBoundary: authority.sourceLspPackBoundary, nuxtAcceptanceBoundary: authority.nuxtAcceptanceBoundary, authReceiptSha256: authIdentity.sha256, vizeProvider: id === profiles[0] ? 'public-node-wrapper+napi' : 'public-platform-root-rust', sdkProvider: id === profiles[2] ? 'qualified-go77dd' : 'public-default7.0.2', accepted: false };
    try {
      const env = cleanEnv({ TMPDIR: runnerTemp });
      if (id === profiles[0]) {
        row.process = command(directory, 'call69-public', process.execPath, [path.join(scripts, 'frozen/call69/run.mjs')], { cwd: root, env: { ...env, CONSUMER_ROOT: root, OUTPUT_DIR: path.join(directory, 'raw'), EXPECTED_VIZE_VERSION: plan.version }, timeout: 300000 });
        success(row.process); const report = read(path.join(directory, 'raw/report.json'));
        assert.equal(report.status, 'PASS'); assert.equal(report.sessions.length, 2); assert(report.sessions.every(r => r.status === 'PASS'));
        row.frozenResult = identity(path.join(directory, 'raw/report.json'));
      } else if (id === profiles[1]) {
        row.process = command(directory, 'completion-public', process.execPath, [path.join(scripts, 'frozen/completion/consumer.mjs'), '--binary', authenticated.standalone.realpath, '--binary-sha256', authenticated.standalone.sha256, '--native', authenticated.stockSdk.realpath, '--vue', authenticated.vue, '--output', path.join(directory, 'raw'), '--release', plan.version, '--source', row.frozenSourceArgument.value], { cwd: root, env, timeout: 300000 });
        success(row.process); const results = read(path.join(directory, 'raw/results.json'));
        assert.equal(results.length, 10); assert(results.every(r => r.passed === true));
        const observed = read(path.join(directory, 'raw/identity.json'));
        assert.equal(observed.releaseSource, plan.candidate); assert.equal(observed.releaseLabel, plan.version);
        assert.equal(observed.binary.sha256, authenticated.standalone.sha256); assert.equal(observed.native.sha256, authenticated.stockSdk.sha256);
        row.frozenResult = identity(path.join(directory, 'raw/identity.json'));
      } else {
        assert(go?.qualified, 'Exact remote77dd provider not authenticated; no default-SDK fallback');
        const config = { schema: 'vize.public.protocol7-unparsed.config.v1', version: plan.version, releaseSource: row.frozenSourceArgument.value, publicPackageJson: path.join(root, 'node_modules/vize/package.json'), publicNative: authenticated.standalone.realpath, publicNativeSha256: authenticated.standalone.sha256, publicArtifactReceipt: authFile, publicArtifactReceiptSha256: authIdentity.sha256, qualifiedNative: go.binary.realpath, qualifiedLibraries: go.librariesFile, qualifiedLibrariesSha256: go.libraryReceipt.sha256, output: path.join(directory, 'raw') };
        save(path.join(directory, 'config.json'), config);
        row.process = command(directory, 'protocol7-public', process.execPath, [path.join(scripts, 'frozen/protocol7/verify.mjs'), path.join(directory, 'config.json')], { cwd: root, env, timeout: 300000 });
        success(row.process); const result = read(path.join(directory, 'raw/result.json'));
        assert.equal(result.behaviorAccepted, true); assert.equal(result.rows.length, 2); assert(result.rows.every(r => r.accepted === true));
        assert.equal(result.releaseSource, plan.candidate); assert.equal(result.version, plan.version);
        assert.equal(result.publicNativeSha256, authenticated.standalone.sha256); assert.equal(result.qualifiedNativeSha256, pins.go.nativeSha256);
        row.goProviderReceiptSha256 = identity(path.join(evidence, 'go-provider-authentication.json')).sha256; row.frozenResult = identity(path.join(directory, 'raw/result.json'));
      }
      row.accepted = true; validateProfile(row, { version: plan.version, source: plan.source, candidate: plan.candidate, sha256: authIdentity.sha256 });
    } catch (error) { row.accepted = false; row.error = { message: error.message, stack: error.stack }; }
    finally {
      // Keep stdout/stderr in raw files, not duplicated into the small profile envelope.
      if (row.process) { delete row.process.stdout; delete row.process.stderr; }
      rows.push(row); save(path.join(directory, 'profile-receipt.json'), row); save(path.join(metadata, id + '.json'), row);
    }
  }
  assert.deepEqual(rows.map(r => r.id), profiles);
  assert(rows.every(r => r.accepted), 'One or more independent public profiles failed; see preserved raw evidence');
  authority.state = 'all-three-public-profiles-passed';
} catch (error) {
  authority.state = 'failed'; authority.error = { message: error.message, stack: error.stack }; process.exitCode = 1;
} finally {
  for (const id of profiles) if (!rows.some(row => row.id === id)) {
    const row = { id, accepted: false, blockedBeforeExecution: true, version: authority.version ?? null, source: authority.source ?? null, candidate: authority.candidate ?? null, soleParent: authority.soleParent ?? null, reason: 'Common public custody gate did not complete', sourceLspPackBoundary: 'No promotion of frozen completion10/owning148 to whole150 or Nuxt acceptance', sourceFullQualification: null, publicFixedAcceptance: null };
    rows.push(row); save(path.join(metadata, id + '.json'), row); save(path.join(evidence, id, 'profile-receipt.json'), row);
  }
  assert.deepEqual(rows.map(row => row.id), profiles);
  try {
    if (authenticated) {
      for (const [name, p] of Object.entries(authenticated.packages)) for (const member of p.installedMembers) {
        const after = identity(member.installed.path); assert.equal(after.sha256, member.installed.sha256, name + ':' + member.member); assert.equal(after.bytes, member.installed.bytes);
      }
      for (const p of [authenticated.standalone, authenticated.addon, authenticated.wrapper, authenticated.stockSdk]) assert.deepEqual(identity(p.path), p);
      if (go) {
        assert.deepEqual(identity(go.binary.path), go.binary);
        for (const item of Object.values(go.actualLibraries)) assert.deepEqual(identity(item.path), item);
      }
      authority.publicAndProviderBytesUnchanged = true;
    }
  } catch (error) { authority.state = 'failed'; authority.postExecutionIdentityError = error.stack; process.exitCode = 1; }
  authority.completedAt = new Date().toISOString();
  authority.profileCount = rows.length; authority.profileResults = rows.map(r => ({ id: r.id, accepted: r.accepted, error: r.error ?? null }));
  authority.publicAuthReceipt = authIdentity ?? null;
  authority.credentialVariables = Object.keys(cleanEnv()).filter(n => /^(GH_TOKEN|GITHUB_TOKEN|NPM_TOKEN|NODE_AUTH_TOKEN)$/.test(n));
  save(path.join(evidence, 'summary.json'), authority); save(path.join(metadata, 'summary.json'), authority);
  for (const file of ['reviewed-consumer-custody-plan.json', 'source-authentication.json', 'go-provider-authentication.json']) {
    const source = path.join(evidence, file); if (fs.existsSync(source)) { assert(fs.statSync(source).size < 512 * 1024); fs.copyFileSync(source, path.join(metadata, file)); }
  }
  save(path.join(metadata, 'raw-evidence-boundary.json'), { localLargeDownloadRequired: false, rawArtifactName: `public-three-profile-raw-${process.env.GITHUB_SHA}-${process.env.GITHUB_RUN_ATTEMPT}`, scope: 'Raw archives, original wire bytes, package tarballs and provider binaries remain in the remote raw artifact. Metadata is a separate small artifact.' });
  console.log(JSON.stringify(authority));
}
