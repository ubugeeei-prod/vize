import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hostPredicate, successorPredicate } from './predicates.mjs';

const githubToken = process.env.GH_TOKEN;
delete process.env.GH_TOKEN; delete process.env.GITHUB_TOKEN;
assert(process.env.RUNNER_TEMP, 'Hosted RUNNER_TEMP required');
const scripts = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.join(process.env.RUNNER_TEMP, 'nuxt3-host-controls-v843-evidence');
fs.mkdirSync(evidence, { recursive: true });
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const hash = data => createHash('sha256').update(data).digest('hex');
const save = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'); };
const env = { ...process.env, CI: '1', NO_COLOR: '1', NUXT_TELEMETRY_DISABLED: '1' };
const commands = [], cases = [];
function run(directory, id, command, args, { cwd = scripts, metadata = false, extraEnv = {}, timeout = 360000 } = {}) {
  const childEnv = { ...env, ...extraEnv }; delete childEnv.GH_TOKEN; delete childEnv.GITHUB_TOKEN;
  if (metadata) { assert.equal(command, 'gh'); assert.equal(args[0], 'api'); assert(args[1].startsWith('repos/ubugeeei-prod/vize')); childEnv.GH_TOKEN = githubToken; }
  const startedAt = new Date().toISOString();
  const result = spawnSync(command, args, { cwd, env: childEnv, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024 });
  const receipt = { id, command, args, cwd, startedAt, endedAt: new Date().toISOString(), status: result.status, signal: result.signal, error: result.error?.message ?? null, metadata };
  save(path.join(directory, id + '.stdout'), result.stdout ?? ''); save(path.join(directory, id + '.stderr'), result.stderr ?? ''); save(path.join(directory, id + '.command.json'), receipt);
  commands.push(receipt); save(path.join(evidence, 'commands.json'), commands); console.log(JSON.stringify(receipt));
  return { ...receipt, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}
function success(result, label) { assert.equal(result.error, null, label); assert.equal(result.signal, null, label); assert.equal(result.status, 0, label); }
function snapshot(root, destination) {
  const symlinks = [];
  function copy(source, target) {
    fs.mkdirSync(target, { recursive: true });
    for (const item of fs.readdirSync(source, { withFileTypes: true })) {
      if (['node_modules', '.git', '.nuxt', '.output', '.cache'].includes(item.name)) continue;
      const from = path.join(source, item.name), to = path.join(target, item.name);
      if (item.isSymbolicLink()) symlinks.push({ path: path.relative(root, from), target: fs.readlinkSync(from) });
      else if (item.isDirectory()) copy(from, to);
      else fs.copyFileSync(from, to);
    }
  }
  copy(root, destination); save(path.join(destination, 'snapshot-symlinks.json'), symlinks);
}
function trace(root) {
  const file = path.join(root, 'host-trace.jsonl'); assert(fs.existsSync(file), 'Host trace must exist');
  const events = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const phases = Object.fromEntries(['request', 'resolved-load', 'host-resolver', 'host-loader', 'transformed-macro', 'plugin-order', 'generated-routes', 'nuxt-options'].map(phase => [phase, events.filter(row => row.phase === phase).length]));
  for (const phase of ['plugin-order', 'generated-routes', 'nuxt-options']) assert(phases[phase] > 0, `Missing ${phase} evidence`);
  const options = events.filter(row => row.phase === 'nuxt-options');
  assert(options.every(row => row.scanPageMeta === true || row.scanPageMeta === 'after-resolve'), 'Metadata scan must be enabled');
  const routes = events.filter(row => row.phase === 'generated-routes');
  for (const route of routes) assert.equal(hash(fs.readFileSync(path.join(root, `generated-routes-${route.sha256}.mjs.txt`))), route.sha256);
  return { events: events.length, phases, ids: [...new Set(events.filter(row => typeof row.id === 'string').map(row => row.id))], options, routes, note: 'Request/load/transform counts are observations, including zero; observation hooks do not replace resolutions, loads or transforms.' };
}
function inspect(root, directory, label, browserInstalled) {
  const output = path.join(directory, label + '.json');
  success(run(directory, label, process.execPath, [path.join(scripts, 'inspect-public.mjs'), root, output, String(browserInstalled)], { cwd: root }), label);
  return read(output);
}
function fresh(id, fixture) {
  const root = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'nuxt3-' + id + '-'));
  fs.cpSync(path.join(scripts, 'fixtures', fixture), root, { recursive: true }); return root;
}
function install(root, directory, extraEnv) {
  success(run(directory, 'prepare', process.execPath, [path.join(root, 'prepare.mjs'), '0.843.0'], { cwd: root, extraEnv }), 'Pinned manifest preparation');
  const pkg = read(path.join(root, 'package.json'));
  assert.deepEqual(pkg.dependencies, { '@vizejs/nuxt': '0.843.0', nuxt: '3.19.3', vue: '3.5.43' });
  assert.deepEqual(pkg.devDependencies, { '@playwright/test': '1.65.0' }); assert.deepEqual(pkg.overrides, { '@nuxt/cli': '3.29.0' });
  save(path.join(directory, 'requested-package.json'), pkg);
  success(run(directory, 'npm-version', 'npm', ['--version'], { cwd: root, extraEnv }), 'npm version');
  const installed = run(directory, 'npm-install', 'npm', ['install', '--no-audit', '--no-fund'], { cwd: root, extraEnv, timeout: 600000 });
  for (const name of ['package.json', 'package-lock.json']) if (fs.existsSync(path.join(root, name))) save(path.join(directory, name), fs.readFileSync(path.join(root, name), 'utf8'));
  success(installed, 'Normal exact npm install');
  const registry = run(directory, 'registry-sdk', 'npm', ['view', '@vizejs/nuxt@0.843.0', 'version', 'dist', 'gitHead', '--json'], { cwd: root, extraEnv }); success(registry, 'Exact public SDK metadata');
  const metadata = JSON.parse(registry.stdout), lock = read(path.join(root, 'package-lock.json'));
  assert.equal(metadata.version, '0.843.0'); assert.equal(metadata.dist.integrity, lock.packages['node_modules/@vizejs/nuxt'].integrity);
  const before = inspect(root, directory, 'public-provider-before', false);
  const cli = fs.realpathSync(path.join(root, 'node_modules/.bin/playwright')); assert(cli.startsWith(root + path.sep));
  const browserVersion = run(directory, 'browser-cli-version', process.execPath, [cli, '--version'], { cwd: root, extraEnv });
  success(browserVersion, 'Installed browser CLI'); assert.equal(browserVersion.stdout.trim(), 'Version 1.65.0');
  success(run(directory, 'browser-install', process.execPath, [cli, 'install', '--with-deps', 'chromium'], { cwd: root, extraEnv, timeout: 600000 }), 'Browser installed through the explicit local CLI');
  const ready = inspect(root, directory, 'public-provider-browser-ready', true); assert.equal(before.sdkTreeSha256, ready.sdkTreeSha256);
  return ready;
}
save(path.join(evidence, 'authority.json'), { version: '0.843.0', sourceFixAcceptance: null, publicFixedAcceptance: null, runner: { node: process.version, versions: process.versions, platform: process.platform, arch: process.arch, os: os.release(), image: process.env.ImageVersion, name: process.env.RUNNER_NAME }, github: { repository: process.env.GITHUB_REPOSITORY, ref: process.env.GITHUB_REF, head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT, actor: process.env.GITHUB_ACTOR }, boundary: 'Six component/host hypotheses followed conditionally by one genuine-public negative baseline; never full qualified-source SDK or public-fixed acceptance.' });
try {
  assert.equal(process.version, 'v24.14.0');
  const manifest = read(path.join(scripts, 'manifest.json')); assert.equal(manifest.version, '0.843.0');
  assert.deepEqual(manifest.variants.map(row => row.id), ['stock-original', 'stock-fallback', 'public-original', 'public-fallback', 'qualified-bridge-original', 'qualified-bridge-fallback']);
  fs.cpSync(scripts, path.join(evidence, 'payload'), { recursive: true });
  for (const file of [...manifest.fixtures, ...manifest.scripts]) { const bytes = fs.readFileSync(path.join(scripts, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(hash(bytes), file.sha256); }
  success(run(evidence, 'predicate-tests', process.execPath, ['--test', path.join(scripts, 'predicates.test.mjs')]), 'Predicate regression tests');
  const source = run(evidence, 'source-commit', 'gh', ['api', 'repos/ubugeeei-prod/vize/commits/v0.843.0'], { metadata: true }); success(source, 'Actual public source');
  const commit = JSON.parse(source.stdout); save(path.join(evidence, 'source-receipt.json'), commit);
  assert.equal(commit.sha, manifest.sourceTag); assert.deepEqual(commit.parents.map(row => row.sha), [manifest.sourceParent]);
  const repository = run(evidence, 'github-repository', 'gh', ['api', 'repos/ubugeeei-prod/vize'], { metadata: true }); success(repository, 'GitHub repository identity');
  const identity = JSON.parse(repository.stdout); assert.equal(identity.full_name, 'ubugeeei-prod/vize'); assert.equal(identity.private, false);
  for (const variant of manifest.variants) {
    const directory = path.join(evidence, variant.id); fs.mkdirSync(directory);
    const root = fresh(variant.id, variant.id), extraEnv = { QA_HOST_PROBE_MODE: variant.mode, QA_HOST_FIXTURE: variant.hostFixture };
    const row = { id: variant.id, root, mode: variant.mode, fixture: variant.hostFixture, qualifiedComponentControl: variant.qualifiedComponentControl, hypothesisMatched: false, sourceFixAcceptance: null, publicFixedAcceptance: null };
    save(path.join(directory, 'root.json'), { root, extraEnv, productCredentialVariables: ['GH_TOKEN', 'GITHUB_TOKEN'].filter(name => env[name] !== undefined) });
    try {
      const before = install(root, directory, extraEnv);
      const outcome = run(directory, 'host-probe', process.execPath, [path.join(root, 'host-only-probe.mjs')], { cwd: root, extraEnv, timeout: 240000 });
      const receipt = read(path.join(root, 'host-probe-receipt.json'));
      const source = fs.readFileSync(path.join(root, 'host-only-probe.mjs'), 'utf8');
      const assertionLine = source.split('\n').findIndex(line => line.includes('assert.deepEqual(receipt.hostMetadata,')) + 1; assert(assertionLine > 0);
      row.predicate = hostPredicate(receipt, outcome, { mode: variant.mode, fixture: variant.hostFixture, root, assertionLine });
      row.trace = trace(root); save(path.join(directory, 'trace-summary.json'), row.trace);
      const after = inspect(root, directory, 'public-provider-after', true); assert.equal(before.sdkTreeSha256, after.sdkTreeSha256, 'Installed public SDK bytes must remain unchanged');
      row.hypothesisMatched = row.predicate.matches;
    } catch (error) { row.unexpected = { message: error.message, stack: error.stack }; }
    finally {
      try { snapshot(root, path.join(directory, 'consumer')); } catch (error) { row.snapshotError = error.message; row.unexpected ??= { message: 'Raw snapshot failed', detail: error.message }; }
      cases.push(row); save(path.join(evidence, 'cases.json'), cases);
    }
  }
  assert.equal(cases.length, 6); assert.equal(new Set(cases.map(row => row.id)).size, 6);
  let successor = { id: 'successor-public-baseline', skipped: true, reason: 'All six diagnostic hypotheses must match first', sourceFixAcceptance: null, publicFixedAcceptance: null };
  if (cases.every(row => row.hypothesisMatched === true && !row.unexpected)) {
    const directory = path.join(evidence, 'successor-public-baseline'); fs.mkdirSync(directory);
    const root = fresh('successor-public-baseline', 'successor');
    successor = { id: 'successor-public-baseline', skipped: false, root, prerequisite: 'All six exact diagnostic hypotheses matched', sourceFixAcceptance: null, publicFixedAcceptance: null };
    try {
      const before = install(root, directory, {});
      assert(!fs.existsSync(path.join(root, 'qa-host-trace.ts')) && !fs.existsSync(path.join(root, 'qualified-page-meta-module.ts')));
      const outcome = run(directory, 'successor-smoke', process.execPath, [path.join(root, 'smoke.mjs'), '--baseline'], { cwd: root, timeout: 300000 });
      successor.predicate = successorPredicate(read(path.join(root, 'receipt.json')), outcome);
      const after = inspect(root, directory, 'public-provider-after', true); assert.equal(before.sdkTreeSha256, after.sdkTreeSha256);
    } catch (error) { successor.unexpected = { message: error.message, stack: error.stack }; }
    finally {
      try { snapshot(root, path.join(directory, 'consumer')); } catch (error) { successor.snapshotError = error.message; successor.unexpected ??= { message: 'Raw snapshot failed', detail: error.message }; }
    }
  }
  save(path.join(evidence, 'successor.json'), successor);
  save(path.join(evidence, 'summary.json'), { variants: cases, successor, sourceFixAcceptance: null, publicFixedAcceptance: null, interpretation: 'Workflow success qualifies only the six exact diagnostic hypotheses and strict genuine-public negative baseline.' });
  assert(cases.every(row => row.hypothesisMatched && !row.unexpected), 'Unexpected diagnostic observation; seventh consumer skipped and all raw evidence retained');
  assert(successor.predicate?.matches && !successor.unexpected, 'Strict successor baseline not calibrated');
} catch (error) {
  save(path.join(evidence, 'campaign-error.json'), { message: error.message, stack: error.stack, sourceFixAcceptance: null, publicFixedAcceptance: null });
  console.error(error); process.exitCode = 1;
}
