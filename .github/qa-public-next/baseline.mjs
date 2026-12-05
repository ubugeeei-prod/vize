import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const githubToken = process.env.GH_TOKEN;
delete process.env.GH_TOKEN;
delete process.env.GITHUB_TOKEN;
const scripts = path.dirname(fileURLToPath(import.meta.url));
assert(process.env.RUNNER_TEMP, 'Hosted RUNNER_TEMP is required');
const evidence = path.join(process.env.RUNNER_TEMP, 'public-next-core-v843-evidence');
fs.mkdirSync(evidence, { recursive: true });
const save = (name, value) => fs.writeFileSync(path.join(evidence, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const hash = value => createHash('sha256').update(value).digest('hex');
const env = { ...process.env, CI: '1', NO_COLOR: '1' };
const commands = [];
function run(id, command, args, { githubMetadata = false, cwd = scripts, timeout = 240000 } = {}) {
  const childEnv = { ...env };
  if (githubMetadata) {
    assert.equal(command, 'gh'); assert.equal(args[0], 'api');
    assert(args[1].startsWith('repos/ubugeeei-prod/vize'));
    childEnv.GH_TOKEN = githubToken;
  }
  const startedAt = new Date().toISOString();
  const result = spawnSync(command, args, { cwd, env: childEnv, timeout, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  save(`${id}.stdout`, result.stdout ?? ''); save(`${id}.stderr`, result.stderr ?? '');
  commands.push({ id, command, args, cwd, startedAt, endedAt: new Date().toISOString(), status: result.status, signal: result.signal, error: result.error?.message ?? null, githubMetadata });
  save(`${id}.command.json`, commands.at(-1)); save('commands.json', commands);
  console.log(JSON.stringify(commands.at(-1)));
  return result;
}
function success(result, label) {
  assert.equal(result.error, undefined, `${label}: ${result.error?.message}`);
  assert.equal(result.signal, null, label); assert.equal(result.status, 0, label);
}
save('authority.json', {
  state: 'raw-observation-only', productAcceptance: null, publicVersion: '0.843.0',
  runner: { node: process.version, versions: process.versions, platform: process.platform, arch: process.arch, os: os.release(), image: process.env.ImageVersion, name: process.env.RUNNER_NAME },
  github: { repository: process.env.GITHUB_REPOSITORY, ref: process.env.GITHUB_REF, head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT, actor: process.env.GITHUB_ACTOR, workflow: process.env.GITHUB_WORKFLOW },
  boundary: 'One public npm consumer; no repository packages, source-built artifacts, native replacements, public writes, or product acceptance classification.',
});
try {
  assert.equal(process.version, 'v24.14.0');
  const manifestBytes = fs.readFileSync(path.join(scripts, 'manifest.json'));
  const manifest = JSON.parse(manifestBytes);
  const gate = read(path.join(scripts, 'gate-v843-raw.json'));
  assert.equal(manifest.executionAuthorized, true);
  assert.equal(gate.mode, 'raw-observation'); assert.equal(gate.version, '0.843.0');
  assert.equal(gate.tagCommit, '90939842b8f666ded4fad29d899bd85bfcf6e98c');
  assert.equal(gate.sourceParent, 'a1312c9b4a3e10c3b3feee4cf4527d58aa9839f0');
  assert.equal(gate.manifestSha256, hash(manifestBytes));
  for (const file of manifest.executionScripts) {
    const data = fs.readFileSync(path.join(scripts, file.path));
    assert.equal(data.length, file.bytes); assert.equal(hash(data), file.sha256);
  }
  fs.cpSync(scripts, path.join(evidence, 'payload'), { recursive: true });
  const repository = run('github-repository', 'gh', ['api', 'repos/ubugeeei-prod/vize'], { githubMetadata: true });
  success(repository, 'Public GitHub repository metadata');
  const repo = JSON.parse(repository.stdout);
  assert.equal(repo.full_name, 'ubugeeei-prod/vize'); assert.equal(repo.private, false);
  save('github-identity.json', { repository: repo.full_name, repositoryId: repo.id, owner: { login: repo.owner.login, id: repo.owner.id }, visibility: repo.visibility, defaultBranch: repo.default_branch, responseSha256: hash(repository.stdout), actor: process.env.GITHUB_ACTOR, workflowHead: process.env.GITHUB_SHA, ref: process.env.GITHUB_REF, runId: process.env.GITHUB_RUN_ID });
  const metadata = run('source-commit', 'gh', ['api', `repos/ubugeeei-prod/vize/commits/v${gate.version}`], { githubMetadata: true });
  success(metadata, 'Actual public tag source');
  const source = JSON.parse(metadata.stdout);
  const sourceReceipt = { repository: 'ubugeeei-prod/vize', ref: `v${gate.version}`, checkedAt: new Date().toISOString(), responseSha256: hash(metadata.stdout), response: source };
  save('source-receipt.json', sourceReceipt);
  assert.equal(source.sha, gate.tagCommit); assert.deepEqual(source.parents.map(row => row.sha), [gate.sourceParent]);
  const root = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'public-next-core-v843-'));
  const dependencies = { vize: gate.version, '@vizejs/native': gate.version, vue: '3.5.45', '@vue/compiler-ssr': '3.5.45', '@vue/server-renderer': '3.5.45', typescript: '7.1.0-beta', lightningcss: '1.33.0' };
  const pkg = { name: 'vize-public-next-core-baseline', private: true, type: 'module', dependencies };
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  save('consumer-root.json', { root, package: pkg, installation: ['npm', 'install', '--no-audit', '--no-fund'], productCredentialsPresent: ['GH_TOKEN', 'GITHUB_TOKEN'].filter(name => env[name] !== undefined) });
  success(run('node-version', process.execPath, ['--version'], { cwd: root }), 'Node version');
  success(run('npm-version', 'npm', ['--version'], { cwd: root }), 'npm version');
  const install = run('npm-install', 'npm', ['install', '--no-audit', '--no-fund'], { cwd: root, timeout: 600000 });
  for (const name of ['package.json', 'package-lock.json']) if (fs.existsSync(path.join(root, name))) save(name, fs.readFileSync(path.join(root, name), 'utf8'));
  success(install, 'Normal exact public npm install');
  const lock = read(path.join(root, 'package-lock.json'));
  save('package-identities.json', Object.entries(lock.packages).map(([location, entry]) => ({ location, version: entry.version, resolved: entry.resolved, integrity: entry.integrity, link: entry.link })));
  for (const [name, version] of Object.entries(dependencies)) {
    const metadata = run(`registry-${name.replaceAll('/', '-')}`, 'npm', ['view', `${name}@${version}`, 'version', 'dist', 'gitHead', '--json'], { cwd: root });
    success(metadata, `Exact registry metadata ${name}`); assert.equal(JSON.parse(metadata.stdout).version, version);
  }
  const observed = run('collect', process.execPath, [path.join(scripts, 'collect.mjs'), root, path.join(evidence, 'collection'), path.join(scripts, 'gate-v843-raw.json'), path.join(evidence, 'source-receipt.json')], { cwd: root, timeout: 1200000 });
  success(observed, 'Complete raw cohort collection');
  save('completion.json', { state: 'raw-observation-complete', productAcceptance: null, beforeVectorsFrozen: false, coreCohorts: 7, version: gate.version, sourceTag: source.sha, sourceParent: source.parents[0].sha, manifestSha256: gate.manifestSha256 });
} catch (error) {
  save('baseline-error.json', { state: 'unexpected-harness-or-provider-error', productAcceptance: null, message: error.message, stack: error.stack });
  console.error(error); process.exitCode = 1;
}
