import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanEnv, command, success, identity, read, save } from '../qa-public-auth-three/io.mjs';
import { sha } from '../qa-public-auth-three/validate.mjs';
import { authenticateSource } from '../qa-public-auth-three/source.mjs';
import { installProfile } from './install-profile.mjs';
import { validateApplicationPlan } from './validate.mjs';
import { artifactPrefixes, dependencySpec, requiredAncestors, scope } from './specs.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url)), common = path.join(scripts, '../qa-public-auth-three');
const id = process.env.COMPOSITE_PROFILE; assert(['props', 'nuxt3', 'nuxt4'].includes(id));
assert(process.env.RUNNER_TEMP && process.env.GITHUB_ACTIONS === 'true', 'Hosted-only execution');
const temp = fs.realpathSync(process.env.RUNNER_TEMP), prefix = artifactPrefixes[id];
const evidence = path.join(temp, prefix + '-evidence'), metadata = path.join(temp, prefix + '-metadata');
fs.mkdirSync(evidence); fs.mkdirSync(metadata);
const authority = { schema: 'vize.public-application.authority.v1', profile: id, state: 'initialized', node: process.version, scope: scope[id],
  github: { repository: process.env.GITHUB_REPOSITORY, ref: process.env.GITHUB_REF, head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT },
  productBuilt: false, sourceFullQualification: null, officialCutAuthorization: null, publicBehaviorAccepted: false };
save(path.join(evidence, 'authority.json'), authority);
let installed, root, authIdentity;
const additionalProviders = [];
try {
  assert.equal(process.version, 'v24.14.0'); assert.equal(process.platform, 'linux'); assert.equal(process.arch, 'x64');
  assert.equal(process.env.GITHUB_REPOSITORY, 'ubugeeei-prod/vize');
  assert(!process.env.NODE_PATH && !process.env.NODE_OPTIONS, 'No ambient Node injection');
  const manifest = read(path.join(scripts, 'manifest.json'));
  authority.payloadManifestSha256 = identity(path.join(scripts, 'manifest.json')).sha256;
  for (const file of manifest.files) { const bytes = fs.readFileSync(path.join(scripts, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(sha(bytes), file.sha256); }
  const rawPlan = process.env.PUBLIC_CUSTODY_PLAN; assert.equal(sha(rawPlan), process.env.PUBLIC_CUSTODY_PLAN_SHA256);
  const plan = validateApplicationPlan(JSON.parse(rawPlan), { version: process.env.PUBLIC_VERSION, candidate: process.env.RELEASE_CANDIDATE, source: process.env.RELEASE_SOURCE }, id);
  authority.version = plan.version; authority.source = plan.source; authority.candidate = plan.candidate;
  save(path.join(evidence, 'reviewed-consumer-custody-plan.json'), rawPlan);
  const source = await authenticateSource(common, evidence, plan, { requiredAncestors: requiredAncestors[id] });
  authority.soleParent = source.soleParent;
  root = fs.mkdtempSync(path.join(temp, prefix + '-fresh-consumer-'));
  const payload = path.join(scripts, 'payloads', id);
  if (id !== 'props') fs.cpSync(payload, root, { recursive: true });
  installed = await installProfile(common, evidence, root, plan, dependencySpec(id, plan.version), source, id === 'nuxt3' ? { '@nuxt/cli': '3.29.0' } : {});
  const authFile = path.join(evidence, 'public-artifact-authentication.json');
  save(authFile, { schema: 'vize.public-artifact-authentication.v1', authAccepted: true, version: plan.version, candidate: plan.candidate, source: plan.source,
    planSha256: sha(rawPlan), sourceAuthentication: source, installedAuthentication: installed, productBuilt: false, scope: scope[id], behaviorAccepted: null });
  authIdentity = identity(authFile);
  if (id === 'props') {
    // Java is a separately observed hosted provider only if the published Pkl wrapper needs it.
    // The runner's documented Java21 home is explicit; no ambient package-manager lookup is added.
    const javaHome = process.env.JAVA_HOME_21_X64;
    assert(javaHome, 'Explicit Ubuntu runner Java21 provider required; no ambient Java lookup');
    const javaEnv = { JAVA_HOME: fs.realpathSync(javaHome), PATH: path.join(fs.realpathSync(javaHome), 'bin') + path.delimiter + process.env.PATH };
    const java = path.join(javaHome, 'bin/java'); success(command(evidence, 'hosted-java21-version', java, ['-version']));
    const javaIdentity = identity(java); additionalProviders.push(javaIdentity); save(path.join(evidence, 'hosted-java21-identity.json'), javaIdentity);
    const result = command(evidence, 'strict-props44', process.execPath, [path.join(payload, 'run.mjs'), root, plan.version], { cwd: root, env: javaEnv, timeout: 12 * 60_000 });
    const runs = fs.readdirSync(root).filter(name => name.startsWith('.vize-props-full-'));
    assert.equal(runs.length, 1); const directory = path.join(root, runs[0]);
    fs.cpSync(directory, path.join(evidence, 'props44'), { recursive: true });
    success(result); const receipt = read(path.join(directory, 'acceptance.json'));
    assert.equal(receipt.publicExecuted, true); assert.equal(receipt.acceptancePassed, true); assert.equal(receipt.qualification, false); assert.equal(receipt.version, plan.version);
    save(path.join(metadata, 'props44-acceptance.json'), receipt);
  } else if (id === 'nuxt3') {
    const browserRoot = path.join(temp, 'public-nuxt3-browser'); fs.mkdirSync(browserRoot);
    const env = cleanEnv({ PLAYWRIGHT_BROWSERS_PATH: browserRoot, NUXT_TELEMETRY_DISABLED: '1', BROWSER: 'none' });
    success(command(evidence, 'normal-playwright-chromium-provider', process.execPath, [path.join(root, 'node_modules/playwright/cli.js'), 'install', 'chromium', '--with-deps'], { cwd: root, env, timeout: 600000 }));
    success(command(evidence, 'browser-provider-identity', process.execPath, [path.join(scripts, 'inspect-browser.mjs'), root, browserRoot, path.join(evidence, 'browser-provider.json')], { cwd: root, env }));
    const browser = read(path.join(evidence, 'browser-provider.json')); const browserIdentity = identity(browser.executable);
    assert.equal(browserIdentity.sha256, browser.sha256); assert.equal(browserIdentity.bytes, browser.bytes); additionalProviders.push(browserIdentity);
    const result = command(evidence, 'strict-nuxt3-hmr-and-host', process.execPath, [path.join(root, 'smoke.mjs')], { cwd: root, env, timeout: 300000 });
    success(result); const receipt = read(path.join(root, 'receipt.json'));
    assert.equal(receipt.baseline, false); assert.equal(receipt.version, plan.version); assert.equal(receipt.passed, true);
    assert.deepEqual(receipt.after, { clientMeta: 'meta-two', server: { status: 200, value: 'meta-two' } });
    assert.deepEqual(receipt.hostMetadata, { status: 200, client: 'host-owned', server: 'host-owned' });
    assert.equal(receipt.noRestart, true); assert.equal(receipt.errorOverlays, 0); assert.deepEqual(receipt.errors, []);
    save(path.join(metadata, 'nuxt3-acceptance.json'), receipt);
  } else {
    const results = [];
    // Both original Nuxt4 behaviors are attempted independently after custody succeeds.
    for (const name of ['smoke.mjs', 'types-smoke.mjs']) results.push(command(evidence, 'strict-nuxt4-' + name.replace('.mjs', ''), process.execPath, [path.join(root, name)], { cwd: root, timeout: 300000 }));
    for (const result of results) success(result);
    const ssr = read(path.join(root, 'receipt.json')), types = read(path.join(root, 'types-receipt.json'));
    assert.equal(ssr.version, plan.version); assert.equal(ssr.passed, true); assert.equal(ssr.results.length, 4);
    assert(ssr.results.every(row => row.status === 200 && row.value === row.expected));
    assert.equal(types.version, plan.version); assert.equal(types.typescript, '6.0.3'); assert.equal(types.passed, true); assert.deepEqual(types.diagnostics, []);
    save(path.join(metadata, 'nuxt4-ssr-acceptance.json'), ssr); save(path.join(metadata, 'nuxt4-types-acceptance.json'), types);
  }
  authority.state = 'strict-profile-passed'; authority.publicBehaviorAccepted = true;
} catch (error) {
  authority.state = 'failed'; authority.error = { message: error.message, stack: error.stack }; process.exitCode = 1;
} finally {
  try {
    if (root) {
      const destination = path.join(evidence, 'runtime-project');
      fs.cpSync(root, destination, { recursive: true, filter: file => !file.split(path.sep).some(name => ['node_modules', '.cache', 'vite-cache'].includes(name)) });
    }
    if (installed) {
      for (const [name, pkg] of Object.entries(installed.packages)) for (const member of pkg.installedMembers) {
        const after = identity(member.installed.path); assert.equal(after.sha256, member.installed.sha256, name + ':' + member.member); assert.equal(after.bytes, member.installed.bytes);
      }
      for (const file of [installed.standalone, installed.addon, installed.wrapper]) assert.deepEqual(identity(file.path), file);
      for (const file of additionalProviders) assert.deepEqual(identity(file.path), file);
      authority.publicAndProviderBytesUnchanged = true;
    }
    for (const file of read(path.join(scripts, 'manifest.json')).files) {
      const bytes = fs.readFileSync(path.join(scripts, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(sha(bytes), file.sha256);
    }
    authority.frozenPayloadBytesUnchanged = true;
  } catch (error) { authority.state = 'failed'; authority.publicBehaviorAccepted = false; authority.postIdentityError = error.stack; process.exitCode = 1; }
  authority.completedAt = new Date().toISOString(); authority.publicAuthReceipt = authIdentity ?? null;
  save(path.join(evidence, 'summary.json'), authority); save(path.join(metadata, 'summary.json'), authority);
  for (const name of ['reviewed-consumer-custody-plan.json', 'source-authentication.json', 'browser-provider.json']) {
    const file = path.join(evidence, name); if (fs.existsSync(file)) { assert(fs.statSync(file).size < 512 * 1024); fs.copyFileSync(file, path.join(metadata, name)); }
  }
  console.log(JSON.stringify(authority));
}
