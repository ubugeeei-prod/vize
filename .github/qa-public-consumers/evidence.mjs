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
const expectations = read(process.env.CASE_EXPECTATIONS ?? path.join(scripts, 'expected-v841.json'));
assert.equal(expectations.version, version, 'Use a reviewed expectation file for each exact public version');
const commands = [];
const cases = [];
save('authority.json', { version, lane, expectations, runner: { node: process.version, versions: process.versions, platform: process.platform, arch: process.arch, os: os.release(), image: process.env.ImageVersion, runner: process.env.RUNNER_NAME }, workflow: { ref: process.env.GITHUB_REF, sha: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT }, boundary: 'Published registry packages or public universal VSIX only; repository checkout contains diagnostic programs, never installed product substitutes.' });
export function run(id, command, args, options = {}) {
  const startedAt = new Date().toISOString();
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 240000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, CI: '1', NUXT_TELEMETRY_DISABLED: '1', NO_COLOR: '1' }, ...options });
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
export function install(dependencies) {
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: `vize-public-${lane}-consumer`, private: true, type: 'module', dependencies }, null, 2));
  requireSuccess(run('npm-install', 'npm', ['install', '--no-audit', '--no-fund']), 'Fresh public npm install');
  const lock = read(path.join(root, 'package-lock.json'));
  save('package-lock.json', lock);
  save('package.json', read(path.join(root, 'package.json')));
  const packages = Object.entries(lock.packages).map(([location, entry]) => ({ location, version: entry.version, resolved: entry.resolved, integrity: entry.integrity, link: entry.link }));
  save('package-identities.json', packages);
  for (const [name, requested] of Object.entries(dependencies)) {
    const installed = read(path.join(root, 'node_modules', name, 'package.json'));
    if (!requested.startsWith('npm:')) assert.equal(installed.version, requested, name);
    if (name === 'vize' || name.startsWith('@vizejs/')) run(`registry-${name.replaceAll('/', '-')}`, 'npm', ['view', `${name}@${version}`, 'version', 'dist', 'gitHead', '--json']);
  }
  for (const entry of packages.filter(entry => /node_modules\/(?:vize$|@vizejs\/)/.test(entry.location))) {
    assert.equal(entry.link, undefined, `No linked product: ${entry.location}`);
    assert.equal(entry.version, version, `Published product version: ${entry.location}`);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//);
    assert.match(entry.integrity, /^sha512-/);
  }
}
export function finish() {
  const unexpected = cases.filter(result => !result.matchesExpectation);
  const summary = { version, lane, checkedAt: new Date().toISOString(), observationComplete: true, fixedGreen: cases.filter(row => row.observed === 'fixed-green').length, knownRed: cases.filter(row => row.observed === 'known-red').length, unexpected: unexpected.map(row => row.id), cases };
  save('summary.json', summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Public ${version}: ${lane}\n\n| Case | Expected | Observed |\n| --- | --- | --- |\n${cases.map(row => `| ${row.id} | ${row.expected} | ${row.observed} |`).join('\n')}\n\nKnown red means the documented unfixed public baseline was reproduced. This does not certify release acceptance. Raw commands and outputs are in the artifact.\n`);
  assert.equal(unexpected.length, 0, `Unexpected outcomes: ${unexpected.map(row => row.id).join(', ')}`);
}
