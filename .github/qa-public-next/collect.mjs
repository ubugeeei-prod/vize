import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

delete process.env.GH_TOKEN;
delete process.env.GITHUB_TOKEN;
const [consumer, destination, gateFile, sourceFile] = process.argv.slice(2);
assert(consumer && destination && gateFile && sourceFile, 'Usage: collect.mjs FRESH_CONSUMER NEW_OUTPUT REVIEWED_GATE.json SOURCE_RECEIPT.json');
const scripts = path.dirname(fileURLToPath(import.meta.url));
const sha = value => createHash('sha256').update(value).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const manifestBytes = fs.readFileSync(path.join(scripts, 'manifest.json'));
const manifest = JSON.parse(manifestBytes);
const gate = read(gateFile);
// Only the reviewed exact-version observation revision may execute; it has no before vector.
assert.equal(manifest.executionAuthorized, true, 'This payload is preparation-only until a reviewed execution revision');
assert.equal(gate.mode, 'raw-observation', 'Uncalibrated corpus cannot be accepted as known-red');
assert.equal(gate.manifestSha256, sha(manifestBytes));
assert.match(gate.version, /^\d+\.\d+\.\d+$/);
assert.match(gate.tagCommit, /^[0-9a-f]{40}$/);
assert.match(gate.sourceParent, /^[0-9a-f]{40}$/);
assert(process.env.RUNNER_TEMP, 'A hosted fresh-consumer RUNNER_TEMP is required');
const root = fs.realpathSync(consumer);
assert(root.startsWith(fs.realpathSync(process.env.RUNNER_TEMP) + path.sep));
for (const item of manifest.files) {
  const data = fs.readFileSync(path.join(scripts, item.path));
  assert.equal(data.length, item.bytes); assert.equal(sha(data), item.sha256);
}
for (const item of manifest.runners) {
  assert.equal(sha(fs.readFileSync(path.join(scripts, item.path))), item.sha256);
  assert.equal(sha(fs.readFileSync(path.join(scripts, item.captureAdapter.path))), item.captureAdapter.sha256);
}
for (const item of manifest.executionScripts) {
  const data = fs.readFileSync(path.join(scripts, item.path));
  assert.equal(data.length, item.bytes); assert.equal(sha(data), item.sha256);
}
const lock = read(path.join(root, 'package-lock.json'));
for (const [name, version] of Object.entries({ vize: gate.version, '@vizejs/native': gate.version, vue: '3.5.45', '@vue/compiler-ssr': '3.5.45', '@vue/server-renderer': '3.5.45', typescript: '7.1.0-beta', lightningcss: '1.33.0' })) {
  assert.equal(read(path.join(root, 'node_modules', name, 'package.json')).version, version, name);
  const entry = lock.packages[`node_modules/${name}`];
  assert.equal(entry.version, version); assert.equal(entry.link, undefined);
  assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//); assert.match(entry.integrity, /^sha512-/);
}
for (const [location, entry] of Object.entries(lock.packages).filter(([location]) => /(?:^|\/)node_modules\/(?:vize|@vizejs\/[^/]+)$/.test(location))) {
  assert.equal(entry.version, gate.version, location); assert.equal(entry.link, undefined);
  assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//); assert.match(entry.integrity, /^sha512-/);
}
fs.mkdirSync(destination);
const save = (name, data) => fs.writeFileSync(path.join(destination, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
save('gate.json', gate); save('package.json', read(path.join(root, 'package.json'))); save('package-lock.json', lock);
save('runner.json', { node: process.version, platform: process.platform, arch: process.arch, os: os.release(), runner: process.env.RUNNER_NAME, workflowHead: process.env.GITHUB_SHA, manifestSha256: sha(manifestBytes) });
const env = { ...process.env, CI: '1', NO_COLOR: '1' }; delete env.GH_TOKEN; delete env.GITHUB_TOKEN;
const sourceReceipt = read(sourceFile);
save('source-receipt.json', sourceReceipt);
assert.equal(sourceReceipt.repository, 'ubugeeei-prod/vize'); assert.equal(sourceReceipt.ref, `v${gate.version}`);
const source = sourceReceipt.response; assert.equal(source.sha, gate.tagCommit); assert.deepEqual(source.parents.map(row => row.sha), [gate.sourceParent]);
const cli = path.join(root, 'node_modules/.bin/vize');
const cliVersion = spawnSync(cli, ['--version'], { cwd: root, encoding: 'utf8', timeout: 30000, env });
save('cli-version-command.json', { command: cli, args: ['--version'], cwd: root, status: cliVersion.status, signal: cliVersion.signal, error: cliVersion.error?.message ?? null, stdout: cliVersion.stdout, stderr: cliVersion.stderr });
assert.equal(cliVersion.status, 0); assert.equal(cliVersion.signal, null); assert.equal(cliVersion.error, undefined);
assert.match(cliVersion.stdout, new RegExp(`\\b${gate.version.replaceAll('.', '\\.')}\\b`));
const require = createRequire(path.join(root, 'package.json'));
const native = require('@vizejs/native'); assert.equal(typeof native.compileSfc, 'function');
function identity(file) {
  const realpath = fs.realpathSync(file); assert(realpath.startsWith(root + path.sep), 'Loaded public image must belong to this fresh consumer');
  const data = fs.readFileSync(realpath); return { path: path.relative(root, file), realpath, bytes: data.length, sha256: sha(data) };
}
const loadedNativeImages = Object.keys(require.cache).filter(file => file.endsWith('.node')).map(identity);
assert(loadedNativeImages.length > 0, 'Record the actual public NAPI image loaded from the fresh root');
save('binary-identities.json', { cli: identity(cli), nativeEntry: identity(require.resolve('@vizejs/native')), loadedNativeImages });
const rows = [];
const linterModes = {
  'linter-review-14435': ['default'],
  'linter-props-14448': ['default', 'shallow', 'warning', 'disabled'],
  'linter-arrow-14462': ['default', 'shallow', 'warning', 'disabled'],
  'linter-cjs-14463': manifest.files.filter(row => row.path.startsWith('fixtures/linter-cjs/')).map(row => path.basename(row.path).slice(0, -4)),
};
function inventory(id, output) {
  if (linterModes[id]) {
    const actual = fs.readdirSync(output).filter(name => name.endsWith('.comparison.json')).sort();
    const expected = linterModes[id].map(name => `${name}.comparison.json`).sort();
    assert.deepEqual(actual, expected, `${id}: exact raw mode inventory`);
    return { observations: actual.length, executionHealthy: actual.every(file => read(path.join(output, file)).executionHealthy === true) };
  }
  if (id === 'compiler-singleton-model') {
    const raw = read(path.join(output, 'compiler-raw.json'));
    const keys = raw.results.map(row => `${row.group}/${row.name}/${JSON.stringify(row.options)}`);
    assert.equal(keys.length, 29); assert.equal(new Set(keys).size, 29);
    return { observations: 29, executionHealthy: raw.results.every(row => row.error === null && row.result !== null) };
  }
  if (id === 'formatter-css-14457') {
    const raw = read(path.join(output, 'css-raw.json'));
    assert.deepEqual(raw.rows.map(row => row.id), ['css-indent', 'css-declined']);
    for (const row of raw.rows) assert.deepEqual(row.passes.map(pass => pass.pass), [1, 2, 3]);
    return { observations: 2, executionHealthy: raw.rows.every(row => row.inputMinified.error === null && row.expectedMinified.error === null && row.passes.every(pass => pass.status === 0 && pass.signal === null && pass.error === null && pass.minified.error === null) && [0, 1].includes(row.finalCheck.status) && row.finalCheck.signal === null && row.finalCheck.error === null) };
  }
  assert.equal(id, 'mapper-required-14436');
  const raw = read(path.join(output, 'mapper-raw.json'));
  assert.deepEqual(raw.rows.map(row => [row.noImplicitAny, row.control]), [[true, false], [true, true], [false, false], [false, true]]);
  return { observations: 4, executionHealthy: raw.rows.every(row => [0, 2].includes(row.status) && row.signal === null && row.error === null && row.stderr === '') };
}
const commands = [
  ['linter-review-14435', 'capture-runners/review.mjs', ['--cli', cli, '--fixture-root', path.join(scripts, 'fixtures/linter-review'), '--out']],
  ['linter-props-14448', 'capture-runners/props.mjs', ['--cli', cli, '--fixture-root', path.join(scripts, 'fixtures/linter-props'), '--shadow-root', path.join(scripts, 'fixtures/shadowed-object-assign'), '--out']],
  ['linter-arrow-14462', 'capture-runners/arrow.mjs', ['--cli', cli, '--fixture-root', path.join(scripts, 'fixtures/linter-arrow'), '--out']],
  ['linter-cjs-14463', 'capture-runners/cjs.mjs', ['--cli', cli, '--fixture-root', path.join(scripts, 'fixtures/linter-cjs'), '--out']],
  ['compiler-singleton-model', 'compiler-observe.mjs', [root]],
  ['formatter-css-14457', 'css-observe.mjs', [root]],
  ['mapper-required-14436', 'mapper-observe.mjs', [root]],
];
for (const [id, script, args] of commands) {
  // Projects must remain beneath the fresh consumer so Vue and mapper package
  // resolution use its normal node_modules ancestry. Copy raw evidence afterward.
  const output = path.join(root, 'raw-corpus', id); fs.mkdirSync(output, { recursive: true });
  const result = spawnSync(process.execPath, [path.join(scripts, script), ...args, output], { cwd: root, encoding: 'utf8', timeout: 240000, maxBuffer: 32 * 1024 * 1024, env: { ...env, QA_CAPTURE_DIR: output } });
  save(`${id}.stdout`, result.stdout ?? ''); save(`${id}.stderr`, result.stderr ?? '');
  fs.cpSync(output, path.join(destination, id), { recursive: true });
  let observedInventory = null, inventoryError = null;
  try { observedInventory = inventory(id, output); } catch (error) { inventoryError = error.message; }
  rows.push({ id, command: process.execPath, args: [path.join(scripts, script), ...args, output], status: result.status, signal: result.signal, error: result.error?.message ?? null, observedInventory, inventoryError, collectionCompleted: result.status === 0 && result.signal === null && !result.error && inventoryError === null && observedInventory?.executionHealthy === true, acceptance: null });
  save('collection.json', { state: 'raw-observation-only', productAcceptance: null, beforeVectorsFrozen: false, rows });
}
assert.equal(rows.length, 7); assert.equal(new Set(rows.map(row => row.id)).size, 7);
assert(rows.every(row => row.collectionCompleted), 'Preserved failed observations require harness investigation; they are never known-red acceptance');
