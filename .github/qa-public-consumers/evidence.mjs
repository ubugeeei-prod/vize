import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const scripts = path.dirname(fileURLToPath(import.meta.url));
export const version = process.env.PUBLIC_VERSION ?? '0.841.0';
assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
export const lane = process.argv[2];
assert(['core', 'nuxt', 'editor'].includes(lane));
export const root = path.resolve(process.env.RUNNER_TEMP, `public-consumer-${lane}`);
export const evidence = path.resolve(process.env.RUNNER_TEMP, `public-evidence-${lane}`);
fs.mkdirSync(root, { recursive: true });
fs.mkdirSync(evidence, { recursive: true });
export const save = (name, value) => fs.writeFileSync(path.join(evidence, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
export const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
export const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
export const expectations = read(process.env.CASE_EXPECTATIONS ?? path.join(scripts, 'expected-v841.json'));
assert.equal(expectations.version, version, 'Use a reviewed expectation file for each exact public version');
const commands = [];
const cases = [];
save('authority.json', { version, lane, expectations, runner: { node: process.version, versions: process.versions, platform: process.platform, arch: process.arch, os: os.release(), image: process.env.ImageVersion, runner: process.env.RUNNER_NAME }, workflow: { ref: process.env.GITHUB_REF, sha: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT }, boundary: 'Published registry packages or public universal VSIX only; repository checkout contains diagnostic programs, never installed product substitutes.' });
export function run(id, command, args, { githubToken = false, ...options } = {}) {
  const startedAt = new Date().toISOString();
  const env = { ...process.env, CI: '1', NUXT_TELEMETRY_DISABLED: '1', NO_COLOR: '1' };
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  if (githubToken) {
    assert.equal(command, 'gh', 'Only explicit GitHub metadata/download children receive GH_TOKEN');
    env.GH_TOKEN = process.env.GH_TOKEN;
  }
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 240000, maxBuffer: 32 * 1024 * 1024, ...options, env });
  save(`${id}.stdout`, result.stdout ?? '');
  save(`${id}.stderr`, result.stderr ?? '');
  const receipt = { id, command, args, cwd: options.cwd ?? root, startedAt, endedAt: new Date().toISOString(), status: result.status, signal: result.signal, error: result.error?.message ?? null };
  commands.push(receipt);
  save(`${id}.command.json`, receipt);
  save('commands.json', commands);
  console.log(JSON.stringify(receipt));
  return result;
}
export function requireSuccess(result, name) {
  assert.equal(result.error, undefined, `${name}: ${result.error?.message}`);
  assert.equal(result.signal, null, name);
  assert.equal(result.status, 0, `${name}\n${result.stderr}\n${result.stdout}`);
}
export function verifySource() {
  assert.match(expectations.sourceTagCommit ?? '', /^[0-9a-f]{40}$/, 'Public candidate tag commit must be frozen before executing consumers');
  assert.match(expectations.sourceParentCommit ?? '', /^[0-9a-f]{40}$/, 'Qualified public source parent must be frozen before executing consumers');
  const ref = `v${version}`;
  const tagRefResult = run('source-tag-ref', 'gh', ['api', `repos/ubugeeei-prod/vize/git/ref/tags/${ref}`], { githubToken: true });
  requireSuccess(tagRefResult, 'Explicit public tag ref');
  const tagRef = JSON.parse(tagRefResult.stdout);
  assert.equal(tagRef.ref, `refs/tags/${ref}`);
  let object = tagRef.object;
  const seen = new Set();
  for (let depth = 0; object?.type === 'tag'; depth += 1) {
    assert(depth < 8, 'Annotated tag depth bound');
    assert.match(object.sha ?? '', /^[0-9a-f]{40}$/);
    assert(!seen.has(object.sha), 'Annotated tag cycle');
    seen.add(object.sha);
    const peeled = run(`source-annotated-tag-${depth}`, 'gh', ['api', `repos/ubugeeei-prod/vize/git/tags/${object.sha}`], { githubToken: true });
    requireSuccess(peeled, 'Annotated public tag');
    object = JSON.parse(peeled.stdout).object;
  }
  assert.equal(object?.type, 'commit');
  assert.equal(object.sha, expectations.sourceTagCommit, 'Explicit tag candidate');
  const result = run('source-commit', 'gh', ['api', `repos/ubugeeei-prod/vize/commits/${object.sha}`], { githubToken: true });
  requireSuccess(result, 'Published tag source metadata');
  const commit = JSON.parse(result.stdout);
  save('source-receipt.json', { repository: 'ubugeeei-prod/vize', ref, checkedAt: new Date().toISOString(), response: commit });
  assert.equal(commit.sha, expectations.sourceTagCommit, 'Actual public tag commit');
  assert.deepEqual(commit.parents.map(parent => parent.sha), [expectations.sourceParentCommit], 'Actual public tag sole parent');
}
export function caseResult(id, actual, fixed, knownRed) {
  const expected = expectations.cases[id];
  assert(expected, `Missing reviewed expectation for ${id}`);
  const observed = fixed ? 'fixed-green' : knownRed ? 'known-red' : 'unexpected';
  cases.push({ id, expected: expected.state, observed, matchesExpectation: expected.state === observed, actual });
  save('cases.json', cases);
  console.log(JSON.stringify(cases.at(-1)));
}
export async function probe(id, action) {
  try { await action(); }
  catch (error) { caseResult(id, { error: { message: error.message, stack: error.stack } }, false, false); }
}
export function install(dependencies, consumerRoot = root, commandId = 'npm-install') {
  fs.mkdirSync(consumerRoot, { recursive: true });
  fs.writeFileSync(path.join(consumerRoot, 'package.json'), JSON.stringify({ name: `vize-public-${lane}-consumer`, private: true, type: 'module', dependencies }, null, 2));
  requireSuccess(run(commandId, 'npm', ['install', '--no-audit', '--no-fund'], { cwd: consumerRoot }), 'Fresh public npm install');
  const lock = read(path.join(consumerRoot, 'package-lock.json'));
  const prefix = consumerRoot === root ? '' : `${commandId}-`;
  save(`${prefix}package-lock.json`, lock);
  save(`${prefix}package.json`, read(path.join(consumerRoot, 'package.json')));
  const packages = Object.entries(lock.packages).map(([location, entry]) => ({ location, version: entry.version, resolved: entry.resolved, integrity: entry.integrity, link: entry.link }));
  save(`${prefix}package-identities.json`, packages);
  for (const [name, requested] of Object.entries(dependencies)) {
    const installed = read(path.join(consumerRoot, 'node_modules', name, 'package.json'));
    if (!requested.startsWith('npm:')) assert.equal(installed.version, requested, name);
    if (name === 'vize' || name.startsWith('@vizejs/')) run(`registry-${name.replaceAll('/', '-')}`, 'npm', ['view', `${name}@${version}`, 'version', 'dist', 'gitHead', '--json']);
  }
  for (const entry of packages.filter(entry => /(?:^|\/)node_modules\/(?:vize|@vizejs\/[^/]+)$/.test(entry.location))) {
    assert.equal(entry.link, undefined, `No linked product: ${entry.location}`);
    assert.equal(entry.version, version, `Published product version: ${entry.location}`);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//);
    assert.match(entry.integrity, /^sha512-/);
  }
}
export function finish() {
  const expectedIds = expectations.lanes[lane];
  assert(Array.isArray(expectedIds) && expectedIds.length > 0, `Missing exact case inventory for ${lane}`);
  const actualIds = cases.map(row => row.id);
  const unexpected = cases.filter(result => !result.matchesExpectation);
  const inventory = { expected: expectedIds, actual: actualIds, missing: expectedIds.filter(id => !actualIds.includes(id)), duplicates: actualIds.filter((id, index) => actualIds.indexOf(id) !== index), extra: actualIds.filter(id => !expectedIds.includes(id)) };
  const summary = { version, lane, checkedAt: new Date().toISOString(), observationComplete: inventory.missing.length === 0 && inventory.duplicates.length === 0 && inventory.extra.length === 0, inventory, fixedGreen: cases.filter(row => row.observed === 'fixed-green').length, knownRed: cases.filter(row => row.observed === 'known-red').length, unexpected: unexpected.map(row => row.id), cases };
  save('summary.json', summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Public ${version}: ${lane}\n\n| Case | Expected | Observed |\n| --- | --- | --- |\n${cases.map(row => `| ${row.id} | ${row.expected} | ${row.observed} |`).join('\n')}\n\nKnown red means the documented unfixed public baseline was reproduced. This does not certify release acceptance. Raw commands and outputs are in the artifact.\n`);
  assert.deepEqual([...actualIds].sort(), [...expectedIds].sort(), 'Exact lane inventory: no missing, duplicate or extra observations');
  assert.equal(unexpected.length, 0, `Unexpected outcomes: ${unexpected.map(row => row.id).join(', ')}`);
}
