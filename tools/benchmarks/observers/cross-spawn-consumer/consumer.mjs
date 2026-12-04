import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const EXPECTED_SOURCE = '2b156b68333211246b7540bab5eb0188a667c129';
const publishedFiles = {
  "LICENSE": "aaa78451b6fecd1b9c4594c796c133c0e90cad100372ff8bc6de615e9ef9adf1",
  "README.md": "cca0429a9e233f13cfef9726d1f2b3018eb51611e7b2673f3d2527c184224a23",
  "index.js": "b8e01cb18ba87ee1b0e5eb2eb1ce6cbb25a2bdd229f9e08671f8a10ed7e3ad35",
  "lib/enoent.js": "0f9aab5c708991cf01d3fda557318c4600a46071138742ee8596244f7fd73ef5",
  "lib/parse.js": "2b0833e03b2cc98b70ed337e5fec7f6929d26fe717ff3f8499e3cf2380457135",
  "lib/util/escape.js": "7009f31c0a9a8a40efd61445b79558de47da9dc8c30b405c02d8b49902d649f7",
  "lib/util/readShebang.js": "db43f4cd694638b5bc9d2f5ce8d215d1a1a6780ceeffec6412327098b52bbee9",
  "lib/util/resolveCommand.js": "34480358d5be44e7349b78ce7fcad57f85b3264408b5333acd4455297e12fdfe",
  "package.json": "80e326ff59f86b09a9bab36800cdc1b40f5e796539c966103c5305d7990b7be1"
};
const expectedInputs = {
  'pnpm-lock.yaml': 'd53a15ef158744160800d893106f006081232a832beaa18cb79f02d09c43dfe0',
  'pnpm-workspace.yaml': '11ee813dd06c7e16b0a0369d2b9fe6583b146610bb12892c244bca1b9d8115d0',
};
const mode = process.argv[2];
assert(['prepare', 'verify'].includes(mode));
const workspace = fs.realpathSync(process.env.GITHUB_WORKSPACE);
const source = fs.realpathSync(path.join(workspace, 'source'));
const driver = fs.realpathSync(path.join(workspace, 'driver'));
const out = process.env.CROSS_SPAWN_OUTPUT;
assert(out && path.isAbsolute(out));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim();
const save = () => fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify(state, null, 2) + '\n');
let state;
if (mode === 'prepare') {
  assert(!fs.existsSync(out), 'fresh evidence directory required');
  fs.mkdirSync(out, { recursive: true });
  state = { source: process.env.SOURCE_SHA, driver: process.env.DRIVER_SHA, platform: process.platform, node: process.version, complete: false, cases: [], errors: [] };
  save();
} else state = JSON.parse(fs.readFileSync(path.join(out, 'state.json')));
function sourceGuard() {
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  assert(['linux', 'win32'].includes(process.platform));
  assert.equal(process.env.SOURCE_SHA, EXPECTED_SOURCE);
  assert.match(process.env.DRIVER_SHA, /^[a-f0-9]{40}$/);
  assert.equal(git(source, 'rev-parse', 'HEAD'), process.env.SOURCE_SHA);
  assert.equal(git(driver, 'rev-parse', 'HEAD'), process.env.DRIVER_SHA);
  assert.equal(git(driver, 'diff', '--name-only', 'HEAD'), '');
  for (const file of ['.github/workflows/shipped-profile-measure.yml', 'tools/benchmarks/observers/cross-spawn-consumer/consumer.mjs']) {
    const bytes = fs.readFileSync(path.join(driver, file));
    const blob = createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + bytes.length + '\0'), bytes])).digest('hex');
    assert.equal(blob, git(driver, 'rev-parse', 'HEAD:' + file), file);
  }
  assert.equal(git(source, 'diff', '--name-only', 'HEAD'), '');
  for (const [file, expected] of Object.entries(expectedInputs)) assert.equal(hash(fs.readFileSync(path.join(source, file))), expected, file);
  assert.equal(state.source, process.env.SOURCE_SHA);
  assert.equal(state.driver, process.env.DRIVER_SHA);
  assert.equal(process.version, 'v24.14.0');
}
function packageGuard(root) {
  const found = [], generated = {};
  const permittedLaunchers = new Set(['node_modules/.bin/node-which', 'node_modules/.bin/node-which.cmd', 'node_modules/.bin/node-which.ps1']);
  function visit(dir, prefix = '') {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name), rel = prefix + name, stat = fs.lstatSync(full);
      if (stat.isDirectory()) visit(full, rel + '/');
      else {
        assert(stat.isFile(), 'installed package file cannot be a symlink');
        const digest = hash(fs.readFileSync(full));
        if (permittedLaunchers.has(rel)) generated[rel] = digest;
        else { found.push(rel); assert.equal(digest, publishedFiles[rel], rel); }
      }
    }
  }
  visit(root);
  assert.deepEqual(found.sort(), Object.keys(publishedFiles).sort());
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version, '7.1.1');
  // These unexecuted pnpm-generated launchers are installation bytes, not published payload.
  return generated;
}
let installed;
try {
  sourceGuard();
  if (mode === 'prepare') assert(!fs.existsSync(path.join(source, 'node_modules')), 'source installation must start empty');
  else {
    assert.equal(state.complete, false);
    assert.equal(state.errors.length, 0);
    const req = createRequire(path.join(source, 'tools/package.json'));
    const YAML = req('yaml');
    const docs = YAML.parseAllDocuments(fs.readFileSync(path.join(source, 'pnpm-lock.yaml'), 'utf8')).map(d => d.toJS());
    assert.equal(docs.length, 2);
    const lock = docs[1];
    assert.deepEqual(Object.keys(lock.packages).filter(k => k.startsWith('cross-spawn@')), ['cross-spawn@7.1.1']);
    const snapshots = Object.entries(lock.snapshots).filter(([,v]) => v.dependencies?.['cross-spawn']);
    assert.equal(snapshots.length, 6);
    for (const [,v] of snapshots) assert.equal(v.dependencies['cross-spawn'], '7.1.1');
    state.consumerSnapshots = snapshots.map(([key]) => key);
    const store = path.join(source, 'node_modules/.pnpm');
    const copies = fs.readdirSync(store).filter(k => k.startsWith('cross-spawn@'));
    assert.deepEqual(copies, ['cross-spawn@7.1.1']);
    installed = fs.realpathSync(path.join(store, copies[0], 'node_modules/cross-spawn'));
    const generatedLaunchers = packageGuard(installed);
    const consumers = new Map(snapshots.map(([key]) => { const at = key.indexOf('@', 1); return [key.slice(0, at) + '@' + key.slice(at + 1).split('(')[0], false]; }));
    state.installedResolvers = [];
    let api;
    for (const directory of fs.readdirSync(store)) for (const key of consumers.keys()) {
      const at = key.indexOf('@', 1), name = key.slice(0, at), version = key.slice(at + 1);
      if (!directory.startsWith(name.replace('/', '+') + '@' + version)) continue;
      const manifest = path.join(store, directory, 'node_modules', name, 'package.json');
      if (!fs.existsSync(manifest)) continue;
      const actual = JSON.parse(fs.readFileSync(manifest));
      if (actual.name !== name || actual.version !== version) continue;
      const fromConsumer = createRequire(manifest), resolved = fs.realpathSync(path.dirname(fromConsumer.resolve('cross-spawn/package.json')));
      assert.equal(resolved, installed);
      state.installedResolvers.push({ consumer: key, manifest, resolved });
      consumers.set(key, true);
      if (name === '@modelcontextprotocol/sdk') api = fromConsumer('cross-spawn');
    }
    assert([...consumers.values()].every(Boolean), 'each locked consumer name/version must resolve the installed repair');
    assert(api, 'actual MCP SDK consumer must resolve cross-spawn');
    state.installed = { root: installed, version: '7.1.1', files: publishedFiles, generatedLaunchers };
    const runtime = path.join(out, 'programs with spaces & percent%'); fs.mkdirSync(runtime);
    const print = path.join(runtime, 'arguments.cjs'); fs.writeFileSync(print, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
    const args = ['plain', 'with spaces', '雪😀', 'a"b', 'a\\\\b', '& echo INJECTION_MUST_NOT_RUN', 'x|y;z=1', '%CROSS_SPAWN_TEST_VALUE%', 'tab\tvalue'];
    const env = { ...process.env, CROSS_SPAWN_TEST_VALUE: 'expanded-value-must-not-appear' };
    function record(id, command, argv, result) {
      const row = { id, command, argv, status: result.status ?? null, signal: result.signal ?? null, error: result.error ? { code: result.error.code, message: result.error.message } : null, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
      state.cases.push(row); save(); return row;
    }
    function exact(id, command, argv, options = {}) {
      const r = record(id, command, argv, api.sync(command, argv, { cwd: runtime, env, encoding: 'utf8', timeout: 10000, ...options }));
      assert.equal(r.status, 0, id); assert.equal(r.signal, null); assert.equal(r.error, null); assert.equal(r.stderr, ''); assert.equal(r.stdout, JSON.stringify(args));
    }
    exact('valid-program-arguments-sync', process.execPath, [print, ...args]);
    await new Promise((resolve, reject) => {
      const child = api(process.execPath, [print, ...args], { cwd: runtime, env }); let stdout = '', stderr = '', failure;
      const timer = setTimeout(() => { child.kill('SIGKILL'); }, 10000);
      child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; }); child.on('error', e => { failure = e; });
      child.on('close', (status, signal) => { clearTimeout(timer); try { const r = record('valid-program-arguments-async', process.execPath, [print, ...args], { status, signal, error: failure, stdout, stderr }); assert.equal(r.status, 0); assert.equal(r.signal, null); assert.equal(r.error, null); assert.equal(r.stderr, ''); assert.equal(r.stdout, JSON.stringify(args)); resolve(); } catch(e) { reject(e); } });
    });
    if (process.platform === 'win32') {
      const batch = path.join(runtime, 'probe with spaces & percent%.cmd');
      const quoteBatchLiteral = value => `"${value.replaceAll('%', '%%')}"`;
      fs.writeFileSync(batch, `@echo off\r\n${quoteBatchLiteral(process.execPath)} ${quoteBatchLiteral(print)} %*\r\nexit /b %errorlevel%\r\n`);
      exact('windows-valid-batch-path', batch, args);
      exact('windows-quoted-batch-path', `"${batch}"`, args);
      const plain = path.join(runtime, 'plain-probe.cmd'); fs.copyFileSync(batch, plain);
      const old = process.env.PATHEXT; process.env.PATHEXT = '.COM;.EXE';
      try {
        const childEnv = Object.fromEntries(Object.entries(env).filter(([k]) => !['PATH', 'PATHEXT'].includes(k.toUpperCase())));
        childEnv.PATH = runtime + path.delimiter + process.env.PATH; childEnv.PATHEXT = '.CMD';
        exact('windows-child-pathext', 'plain-probe', args, { env: childEnv });
      } finally { if (old === undefined) delete process.env.PATHEXT; else process.env.PATHEXT = old; }
      const command = 'plain-probe definitely-not-an-argument';
      const r = record('windows-mixed-command-fails-enoent', command, args, api.sync(command, args, { cwd: runtime, env, encoding: 'utf8', timeout: 10000 }));
      assert.equal(r.error?.code, 'ENOENT'); assert.notEqual(r.status, 0); assert.equal(r.stdout, '');
      assert.equal(state.cases.length, 6);
    } else { assert.equal(process.platform, 'linux'); assert.equal(state.cases.length, 2); state.windowsCases = 'not applicable to this Linux job'; }
    state.complete = true;
  }
} catch (e) { state.complete = false; state.errors.push({ message: e.message, stack: e.stack }); process.exitCode = 1; }
finally { try { sourceGuard(); if (installed) { const generated = packageGuard(installed); if (state.installed) assert.deepEqual(generated, state.installed.generatedLaunchers); } state.finalCustody = true; } catch(e) { state.complete = false; state.finalCustody = false; state.errors.push({ message: e.message, stack: e.stack }); process.exitCode = 1; } save(); }
