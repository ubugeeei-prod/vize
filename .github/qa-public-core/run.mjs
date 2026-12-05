import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanEnv, command, success, identity, read, save } from '../qa-public-auth-three/io.mjs';
import { sha } from '../qa-public-auth-three/validate.mjs';
import { authenticateSource } from '../qa-public-auth-three/source.mjs';
import { installCoreAndAuthenticate } from './install.mjs';
import { validatePlan } from './validate.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const common = path.join(scripts, '../qa-public-auth-three');
assert(process.env.RUNNER_TEMP && process.env.GITHUB_ACTIONS === 'true', 'Hosted-only execution');
const temp = fs.realpathSync(process.env.RUNNER_TEMP);
const evidence = path.join(temp, 'public-core-evidence'), metadata = path.join(temp, 'public-core-metadata');
fs.mkdirSync(evidence); fs.mkdirSync(metadata);
const authority = { schema: 'vize.public-core.authority.v1', state: 'initialized', node: process.version,
  github: { repository: process.env.GITHUB_REPOSITORY, ref: process.env.GITHUB_REF, head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT },
  productBuilt: false, sourceFullQualification: null, officialCutAuthorization: null, publicBehaviorAccepted: false,
  boundary: 'Core74/standard published beta only. No default702/Go77dd LSP, Nuxt, Pkl or whole-product claim.' };
save(path.join(evidence, 'authority.json'), authority);
let installed, authIdentity;
try {
  assert.equal(process.version, 'v24.14.0'); assert.equal(process.platform, 'linux'); assert.equal(process.arch, 'x64');
  assert.equal(process.env.GITHUB_REPOSITORY, 'ubugeeei-prod/vize');
  assert(!process.env.NODE_PATH && !process.env.NODE_OPTIONS, 'No ambient Node injection');
  const manifest = read(path.join(scripts, 'manifest.json'));
  authority.payloadManifestSha256 = identity(path.join(scripts, 'manifest.json')).sha256;
  for (const file of manifest.files) { const bytes = fs.readFileSync(path.join(scripts, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(sha(bytes), file.sha256); }
  fs.cpSync(scripts, path.join(evidence, 'payload'), { recursive: true });
  success(command(evidence, 'pure-core-validator-controls', process.execPath, ['--test', path.join(scripts, 'validate.test.mjs')]));
  const rawPlan = process.env.PUBLIC_CUSTODY_PLAN;
  assert.equal(sha(rawPlan), process.env.PUBLIC_CUSTODY_PLAN_SHA256);
  const plan = validatePlan(JSON.parse(rawPlan), { version: process.env.PUBLIC_VERSION, candidate: process.env.RELEASE_CANDIDATE, source: process.env.RELEASE_SOURCE });
  authority.version = plan.version; authority.source = plan.source; authority.candidate = plan.candidate;
  save(path.join(evidence, 'reviewed-consumer-custody-plan.json'), rawPlan);
  const pins = read(path.join(scripts, 'pins.json'));
  const source = await authenticateSource(common, evidence, plan, pins);
  authority.soleParent = source.soleParent;
  const root = fs.mkdtempSync(path.join(temp, 'public-core-fresh-consumer-'));
  installed = await installCoreAndAuthenticate(common, evidence, root, plan, pins, source);
  const authFile = path.join(evidence, 'public-artifact-authentication.json');
  save(authFile, { schema: 'vize.public-artifact-authentication.v1', authAccepted: true, version: plan.version, candidate: plan.candidate, source: plan.source,
    planSha256: sha(rawPlan), sourceAuthentication: source, installedAuthentication: installed, productBuilt: false,
    scope: 'Public npm custody and standard beta SDK identity only; no behavior acceptance implied.' });
  authIdentity = identity(authFile);
  const output = path.join(evidence, 'core74');
  const result = command(evidence, 'strict-core74', process.execPath, [path.join(scripts, 'payload/run.mjs'), root, plan.version, output], {
    cwd: root, env: cleanEnv({ CORE_PUBLIC_AUTH_RECEIPT: authFile, CORE_PUBLIC_AUTH_RECEIPT_SHA256: authIdentity.sha256 }), timeout: 35 * 60_000,
  });
  success(result);
  const summary = read(path.join(output, 'summary.json')), rows = read(path.join(output, 'cohorts.json'));
  assert.equal(summary.state, 'all-eight-core-cohorts-passed'); assert.equal(summary.publicBehaviorAccepted, true);
  assert.equal(summary.version, plan.version); assert.equal(summary.candidate, plan.candidate); assert.equal(summary.source, plan.source);
  assert.equal(rows.length, 8); assert(rows.every(row => row.accepted === true));
  assert.equal(rows.reduce((count, row) => count + row.observations, 0), 74);
  save(path.join(metadata, 'core74-summary.json'), summary); save(path.join(metadata, 'core74-cohorts.json'), rows);
  authority.state = 'all-eight-core-cohorts-passed'; authority.publicBehaviorAccepted = true;
} catch (error) {
  authority.state = 'failed'; authority.error = { message: error.message, stack: error.stack }; process.exitCode = 1;
} finally {
  try {
    if (installed) {
      for (const [name, pkg] of Object.entries(installed.packages)) for (const member of pkg.installedMembers) {
        const after = identity(member.installed.path); assert.equal(after.bytes, member.installed.bytes); assert.equal(after.sha256, member.installed.sha256, name + ':' + member.member);
      }
      for (const file of [installed.standalone, installed.addon, installed.wrapper, installed.betaSdk, installed.betaTsc, installed.betaDispatcher]) assert.deepEqual(identity(file.path), file);
      authority.publicAndProviderBytesUnchanged = true;
    }
  } catch (error) { authority.state = 'failed'; authority.publicBehaviorAccepted = false; authority.postIdentityError = error.stack; process.exitCode = 1; }
  authority.completedAt = new Date().toISOString(); authority.publicAuthReceipt = authIdentity ?? null;
  save(path.join(evidence, 'summary.json'), authority); save(path.join(metadata, 'summary.json'), authority);
  for (const name of ['reviewed-consumer-custody-plan.json', 'source-authentication.json']) {
    const file = path.join(evidence, name); if (fs.existsSync(file)) { assert(fs.statSync(file).size < 512 * 1024); fs.copyFileSync(file, path.join(metadata, name)); }
  }
  save(path.join(metadata, 'raw-evidence-boundary.json'), { localLargeDownloadRequired: false, rawArtifactName: `public-core-raw-${process.env.GITHUB_SHA}-${process.env.GITHUB_RUN_ATTEMPT}`,
    scope: 'Whole normal package/official artifact archives and raw observations remain remote. Partial metadata does not claim a locally rehashed whole archive.' });
  console.log(JSON.stringify(authority));
}
