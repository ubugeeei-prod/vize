import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assertBinaryIdentity } from './qualification.mjs';

delete process.env.GH_TOKEN; delete process.env.GITHUB_TOKEN;
assert(process.env.RUNNER_TEMP, 'Hosted RUNNER_TEMP is required');
const scripts = path.dirname(fileURLToPath(import.meta.url));
const metadata = path.join(process.env.RUNNER_TEMP, 'go-companion-metadata');
const bundles = path.join(process.env.RUNNER_TEMP, 'go-companion-bundles');
const stage = path.join(process.env.RUNNER_TEMP, 'go-companion-stage');
const provider = path.join(stage, 'provider');
const binary = path.join(process.env.RUNNER_TEMP, 'tsgo');
const manifest = JSON.parse(fs.readFileSync(path.join(scripts, 'manifest.json'), 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const save = (name, value) => fs.writeFileSync(path.join(metadata, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
const env = { ...process.env, NO_COLOR: '1' };
for (const directory of [metadata, bundles, stage]) fs.mkdirSync(directory, { recursive: true });
fs.cpSync(scripts, path.join(metadata, 'payload'), { recursive: true });
save('authority.json', { scope: manifest.scope, expected: manifest, runner: { node: process.version, platform: process.platform, arch: process.arch, os: os.release(), image: process.env.ImageVersion, name: process.env.RUNNER_NAME }, github: { repository: process.env.GITHUB_REPOSITORY, ref: process.env.GITHUB_REF, head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT, actor: process.env.GITHUB_ACTOR }, productVizeBuilt: false, productVizeInstalled: false, productCredentialVariables: ['GH_TOKEN', 'GITHUB_TOKEN'].filter(name => env[name] !== undefined) });
save('qualification.json', { qualified: false, state: 'initialized', expectedBinary: manifest.binary, scope: manifest.scope });
const commands = [];
function run(id, command, args, { cwd = scripts, timeout = 120000 } = {}) {
  const startedAt = new Date().toISOString();
  const result = spawnSync(command, args, { cwd, env, timeout, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const receipt = { id, command, args, cwd, startedAt, endedAt: new Date().toISOString(), status: result.status, signal: result.signal, error: result.error?.message ?? null };
  save(id + '.stdout', result.stdout ?? ''); save(id + '.stderr', result.stderr ?? ''); save(id + '.command.json', receipt);
  commands.push(receipt); save('commands.json', commands); console.log(JSON.stringify(receipt));
  return { ...receipt, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}
function success(result, label) { assert.equal(result.error, null, label); assert.equal(result.signal, null, label); assert.equal(result.status, 0, label); }
function identity(file) {
  const stat = fs.lstatSync(file), bytes = fs.readFileSync(file);
  return { path: file, realpath: fs.realpathSync(file), bytes: bytes.length, sha256: hash(bytes), mode: stat.mode, modeOctal: (stat.mode & 0o7777).toString(8), isRegularFile: stat.isFile() && !stat.isSymbolicLink() };
}
try {
  assert.equal(process.version, 'v24.14.0'); assert.equal(process.platform, 'linux'); assert.equal(process.arch, 'x64');
  for (const file of manifest.scripts) { const data = fs.readFileSync(path.join(scripts, file.path)); assert.equal(data.length, file.bytes); assert.equal(hash(data), file.sha256); }
  assert.equal(hash(fs.readFileSync(path.join(scripts, 'build-exact-upstream-tsgo.sh'))), manifest.recipeAuthority.scriptSha256);
  assert.equal(hash(fs.readFileSync(path.join(scripts, 'make-libraries-receipt.mjs'))), manifest.libraryReceiptGenerator.sha256);
} catch (error) {
  save('initialization-error.json', { message: error.message, stack: error.stack }); process.exitCode = 1;
}
if (process.argv[2] === '--initialize' || process.exitCode) {
  console.log(JSON.stringify({ state: process.exitCode ? 'initialization-failed' : 'initialized', qualified: false }));
} else {
  const checkout = fs.realpathSync(process.argv[2]);
  const tsc = path.join(checkout, 'tsc');
  let bytesQualified = false, failure = null, actualBinary = null, version = null;
  function sourceIdentity(label) {
    const result = {};
    for (const [key, args] of Object.entries({ commit: ['rev-parse', 'HEAD'], tree: ['rev-parse', 'HEAD^{tree}'], status: ['status', '--porcelain', '--untracked-files=all'], remote: ['remote', 'get-url', 'origin'] })) {
      const command = run(label + '-' + key, 'git', ['-C', checkout, ...args]); success(command, label + ' ' + key); result[key] = command.stdout.trim();
    }
    result.goMod = identity(path.join(tsc, 'go.mod')); result.goSum = identity(path.join(tsc, 'go.sum'));
    save(label + '.json', result);
    assert.equal(result.commit, manifest.upstream.commit); assert.equal(result.tree, manifest.upstream.tree); assert.equal(result.status, '');
    assert.equal(result.remote.replace(/\.git$/, '').toLowerCase(), 'https://github.com/microsoft/typescript');
    assert.equal(result.goMod.sha256, manifest.upstream.goModSha256);
    return result;
  }
  function stageActualFiles() {
    fs.mkdirSync(provider, { recursive: true });
    if (fs.existsSync(binary)) { fs.copyFileSync(binary, path.join(provider, 'tsgo')); fs.chmodSync(path.join(provider, 'tsgo'), fs.statSync(binary).mode & 0o7777); }
    for (const name of fs.readdirSync(process.env.RUNNER_TEMP).filter(name => name.endsWith('.d.ts')).sort()) fs.copyFileSync(path.join(process.env.RUNNER_TEMP, name), path.join(provider, name));
  }
  function observeLibraryCopies() {
    const sourceDirectory = path.join(tsc, 'internal/bundled/libs');
    const sourceNames = fs.existsSync(sourceDirectory) ? fs.readdirSync(sourceDirectory).filter(name => name.endsWith('.d.ts')).sort() : [];
    const copyNames = fs.readdirSync(process.env.RUNNER_TEMP).filter(name => name.endsWith('.d.ts')).sort();
    const files = [...new Set([...sourceNames, ...copyNames])].sort().map(file => {
      const source = path.join(sourceDirectory, file), copied = path.join(process.env.RUNNER_TEMP, file), packaged = path.join(provider, file);
      const sourceIdentity = fs.existsSync(source) ? identity(source) : null;
      const copyIdentity = fs.existsSync(copied) ? identity(copied) : null;
      const providerIdentity = fs.existsSync(packaged) ? identity(packaged) : null;
      return { file, source: sourceIdentity, originalBuildCopy: copyIdentity, provider: providerIdentity, bytesMatchSource: sourceIdentity !== null && copyIdentity?.sha256 === sourceIdentity.sha256 && copyIdentity.bytes === sourceIdentity.bytes && providerIdentity?.sha256 === sourceIdentity.sha256 && providerIdentity.bytes === sourceIdentity.bytes };
    });
    save('library-copy-observation.json', { sourceNames, copyNames, files, qualificationByThisObservationAlone: false });
  }
  try {
    success(run('qualification-tests', process.execPath, ['--test', path.join(scripts, 'qualification.test.mjs')]), 'Byte qualification predicate regressions');
    assert.equal(manifest.upstream.repository, 'microsoft/TypeScript');
    assert.equal(manifest.binary.sha256, '77dd575e73107c00cc95cbccc3764ab7210089b5634f75e219b61632bd5d230b');
    assert.equal(manifest.binary.bytes, 36698345);
    sourceIdentity('source-before');
    const safeFields = ['GOVERSION', 'GOOS', 'GOARCH', 'GOAMD64', 'CGO_ENABLED', 'GOFLAGS', 'GOTOOLCHAIN', 'GOWORK', 'GOENV', 'GOMOD', 'GOMODCACHE', 'GOPATH', 'GOCACHE', 'GOROOT', 'GOTOOLDIR', 'GOEXPERIMENT', 'CC', 'CXX'];
    const goEnvResult = run('go-environment', 'go', ['env', '-json', ...safeFields], { cwd: tsc }); success(goEnvResult, 'Safe Go environment fields');
    const goEnv = JSON.parse(goEnvResult.stdout); save('go-environment.json', goEnv);
    assert.equal(goEnv.GOVERSION, 'go1.26.6'); assert.equal(goEnv.GOOS, 'linux'); assert.equal(goEnv.GOARCH, 'amd64'); assert.equal(goEnv.GOFLAGS, '');
    assert.equal(fs.realpathSync(goEnv.GOMOD), fs.realpathSync(path.join(tsc, 'go.mod')));
    const go = path.join(goEnv.GOROOT, 'bin/go');
    const selectedGo = process.env.PATH.split(path.delimiter).map(directory => path.join(directory, 'go')).find(file => fs.existsSync(file));
    assert.equal(fs.realpathSync(selectedGo), fs.realpathSync(go)); save('go-toolchain-binary.json', identity(go));
    const toolchainVersion = run('go-version', go, ['version'], { cwd: tsc }); success(toolchainVersion, 'Exact Go version'); assert.equal(toolchainVersion.stdout, 'go version go1.26.6 linux/amd64\n');
    assert(!fs.existsSync(binary), 'Fresh producer output must not pre-exist');
    save('build-controls.json', { cwd: tsc, recipe: manifest.recipe, scriptSha256: manifest.recipeAuthority.scriptSha256, originalScriptUnchanged: true, shell: 'bash --noprofile --norc -e -o pipefail -x', source: manifest.upstream, toolchain: goEnv, speculativeFallback: false });
    const build = run('go-build-original-recipe', 'bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-x', path.join(scripts, 'build-exact-upstream-tsgo.sh')], { cwd: tsc, timeout: 1800000 });
    // The first post-build binary operation records and checks bytes, before --version.
    if (fs.existsSync(binary)) { actualBinary = identity(binary); save('built-binary.json', actualBinary); }
    success(build, 'Original noembed/trimpath recipe'); assert(actualBinary, 'Build must produce its named binary');
    assertBinaryIdentity(actualBinary, manifest.binary);
    const versionResult = run('companion-version', binary, ['--version'], { cwd: tsc }); success(versionResult, 'Hash-qualified binary version');
    assert.equal(versionResult.stdout, manifest.binary.versionStdout); version = versionResult.stdout;
    sourceIdentity('source-after');
    stageActualFiles();
    const sourceDirectory = path.join(tsc, 'internal/bundled/libs');
    const names = fs.readdirSync(sourceDirectory).filter(name => name.endsWith('.d.ts')).sort();
    assert.deepEqual(fs.readdirSync(provider).filter(name => name.endsWith('.d.ts')).sort(), names);
    const libraries = names.map(file => {
      const source = path.join(sourceDirectory, file), originalCopy = path.join(process.env.RUNNER_TEMP, file), packaged = path.join(provider, file);
      assert.deepEqual(fs.readFileSync(originalCopy), fs.readFileSync(source)); assert.deepEqual(fs.readFileSync(packaged), fs.readFileSync(source));
      return { file, sourcePath: path.relative(checkout, source), buildCopyPath: path.relative(process.env.RUNNER_TEMP, originalCopy), providerPath: 'provider/' + file, bytes: fs.statSync(source).size, sha256: hash(fs.readFileSync(packaged)), sourceMode: fs.statSync(source).mode, buildCopyMode: fs.statSync(originalCopy).mode, providerMode: fs.statSync(packaged).mode };
    });
    save('all-libraries-identity.json', { files: libraries, count: libraries.length, adjacentToBinary: true });
    const libraryReceipt = path.join(metadata, 'libraries-receipt.json');
    success(run('unchanged-library-authentication', process.execPath, [path.join(scripts, 'make-libraries-receipt.mjs'), checkout, path.join(provider, 'tsgo'), libraryReceipt], { cwd: tsc }), 'Unchanged exact-checkout library authenticator');
    const receipt = JSON.parse(fs.readFileSync(libraryReceipt, 'utf8'));
    assert.equal(receipt.nativeSha256, manifest.binary.sha256); assert.equal(receipt.upstream, manifest.upstream.commit);
    assert.deepEqual(receipt.files, libraries.map(({ file, sha256 }) => ({ file, sha256 })));
    fs.copyFileSync(libraryReceipt, path.join(provider, 'libraries-receipt.json'));
    save('packaged-binary.json', identity(path.join(provider, 'tsgo')));
    bytesQualified = true;
  } catch (error) {
    failure = { message: error.message, stack: error.stack }; save('producer-error.json', failure);
    try { sourceIdentity('source-after-failure'); } catch (sourceError) { save('source-after-failure-error.json', { message: sourceError.message }); }
  }
  let bundle = null;
  try {
    observeLibraryCopies();
    if (fs.existsSync(binary)) {
      stageActualFiles();
      observeLibraryCopies();
      if (!actualBinary) { actualBinary = identity(binary); save('built-binary.json', actualBinary); }
      const provenance = { bytesAuthenticated: bytesQualified, expected: manifest.binary, actual: actualBinary, version, upstream: manifest.upstream, recipe: manifest.recipeAuthority, librariesReceipt: fs.existsSync(path.join(metadata, 'libraries-receipt.json')) ? identity(path.join(metadata, 'libraries-receipt.json')) : null, failure, scope: manifest.scope };
      fs.writeFileSync(path.join(provider, 'provider-identity.json'), JSON.stringify(provenance, null, 2) + '\n');
      const file = path.join(bundles, 'typescript-go-companion-provider.tar.gz');
      const archived = run('package-provider', 'tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner', '-czf', file, '-C', stage, 'provider']);
      success(archived, 'Mode-preserving named provider archive'); bundle = identity(file); save('provider-bundle.json', bundle);
    }
  } catch (error) { failure ??= { message: error.message, stack: error.stack }; save('packaging-error.json', { message: error.message, stack: error.stack }); }
  const qualified = bytesQualified && !failure && bundle !== null;
  save('qualification.json', { qualified, state: qualified ? 'exact-companion-and-libraries-qualified' : 'failed-not-qualified', binary: actualBinary, expectedBinary: manifest.binary, version, upstream: manifest.upstream, bundle, failure, scope: manifest.scope, sourceFixAcceptance: null, publicFixedAcceptance: null, productVizeBuilt: false, productVizeInstalled: false });
  if (!qualified) { console.error('Companion did not meet the exact byte/toolchain/source/library controls'); process.exitCode = 1; }
}
