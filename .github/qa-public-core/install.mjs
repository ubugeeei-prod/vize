import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { command, success, download, read, save, identity, owned, unpack } from '../qa-public-auth-three/io.mjs';
import { productNames, sha, registryUrl, validateRegistry, verifySri, linuxX64Elf } from '../qa-public-auth-three/validate.mjs';
import { exactDependencies, validatePins, validatePlan, validateBetaSdkIdentity, validateBetaVersion } from './validate.mjs';
import { resolveBetaModule } from './payload/auth.mjs';

export async function installCoreAndAuthenticate(commonScripts, evidence, root, plan, pins, source) {
  const expectedHelpers = fileURLToPath(new URL('../qa-public-auth-three/', import.meta.url));
  assert.equal(fs.realpathSync(commonScripts), fs.realpathSync(expectedHelpers), 'Use only the unchanged approved archive and inspection helpers');
  validatePins(pins);
  validatePlan(plan, { version: plan.version, candidate: plan.candidate, source: plan.source }, pins);
  const dependencies = exactDependencies(plan.version, pins);
  save(path.join(root, 'package.json'), { name: 'vize-independent-public-core-consumer', private: true, version: '0.0.0', type: 'module', dependencies });
  success(command(evidence, 'npm-version', 'npm', ['--version'], { cwd: root }));
  const installed = command(evidence, 'normal-npm-install', 'npm', ['install', '--no-audit', '--no-fund'], { cwd: root, timeout: 600000 });
  for (const name of ['package.json', 'package-lock.json']) if (fs.existsSync(path.join(root, name))) fs.copyFileSync(path.join(root, name), path.join(evidence, name));
  success(installed);
  assert(fs.lstatSync(path.join(root, 'node_modules')).isDirectory());
  const lock = read(path.join(root, 'package-lock.json'));
  for (const [key, row] of Object.entries(lock.packages)) {
    if (!/(?:^|\/)node_modules\/(?:vize|@vizejs\/[^/]+)$/.test(key)) continue;
    assert.equal(row.version, plan.version); assert.equal(row.link, undefined);
    registryUrl(row.resolved); assert.match(row.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  }
  const require = createRequire(path.join(root, 'package.json'));
  const packages = {};
  for (const [name, version] of Object.entries(dependencies)) {
    const label = name.replaceAll('/', '_').replace('@', ''), packageRoot = path.join(root, 'node_modules', name);
    assert(fs.lstatSync(packageRoot).isDirectory() && !fs.lstatSync(packageRoot).isSymbolicLink()); owned(root, packageRoot);
    const manifest = read(path.join(packageRoot, 'package.json'));
    assert.equal(manifest.name, name); assert.equal(manifest.version, version);
    const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`, { redirect: 'error', signal: AbortSignal.timeout(60000), headers: { accept: 'application/json', 'cache-control': 'no-cache' } });
    const text = await response.text(); save(path.join(evidence, label + '.registry.json'), text);
    save(path.join(evidence, label + '.registry.http.json'), { status: response.status, date: response.headers.get('date'), sha256: sha(text) }); assert.equal(response.status, 200);
    const metadata = JSON.parse(text);
    // Non-product packages retain their own upstream histories, never the Vize candidate.
    const checked = productNames.includes(name) ? metadata : { ...metadata, gitHead: undefined };
    validateRegistry(checked, lock.packages['node_modules/' + name], name, version, plan.registryObservedIntegrity[name], plan.candidate);
    const archive = path.join(evidence, label + '.tgz');
    const tar = await download(metadata.dist.tarball, archive, 256 * 1024 * 1024); verifySri(tar, metadata.dist.integrity);
    const destination = path.join(evidence, label + '-tar');
    const members = unpack(commonScripts, evidence, label + '-tar', 'tar', archive, destination), fileRows = members.filter(row => !row.directory);
    assert(fileRows.length > 0);
    const installedMembers = [];
    for (const row of fileRows) {
      assert(row.path.startsWith('package/')); const relative = row.path.slice('package/'.length); assert(relative);
      const target = path.join(packageRoot, relative); owned(packageRoot, target); assert(fs.lstatSync(target).isFile());
      const actual = identity(target); assert.equal(actual.bytes, row.bytes); assert.equal(actual.sha256, row.sha256);
      if (name === '@vizejs/native-linux-x64-gnu' && relative === 'vize') { assert.equal(row.mode, 0o755); assert.equal(actual.mode, 0o755); }
      installedMembers.push({ member: row.path, tarMode: row.mode, installed: actual });
    }
    assert.equal(fileRows.filter(row => row.path === 'package/package.json').length, 1);
    packages[name] = { manifest: identity(path.join(packageRoot, 'package.json')), version, registryMetadataSha256: sha(text), archive: identity(archive), integrity: metadata.dist.integrity, gitHead: metadata.gitHead ?? null, installedMembers };
  }
  const platform = path.join(root, 'node_modules/@vizejs/native-linux-x64-gnu');
  const cli = owned(platform, path.join(platform, 'vize')), addon = owned(platform, require.resolve('@vizejs/native-linux-x64-gnu'));
  owned(path.join(root, 'node_modules/@vizejs/native'), require.resolve('@vizejs/native'));
  assert.equal(path.dirname(addon), fs.realpathSync(platform)); assert(addon.endsWith('.node'));
  assert.equal(identity(cli).sha256, source.cli.sha256); assert.equal(identity(cli).bytes, source.cli.bytes);
  assert.equal(identity(addon).sha256, source.nativeReceipt.sha256); assert.equal(identity(addon).bytes, source.nativeReceipt.bytes);
  linuxX64Elf(fs.readFileSync(cli)); linuxX64Elf(fs.readFileSync(addon));
  const actualProvider = path.join(evidence, 'loaded-public-napi.json');
  success(command(evidence, 'load-actual-public-napi', process.execPath, [path.join(commonScripts, 'inspect-installed.mjs'), root, actualProvider], { cwd: root }));
  const loaded = read(actualProvider); assert.equal(loaded.images[0].sha256, source.nativeReceipt.sha256); assert.equal(loaded.platformNode, addon);
  assert.equal(loaded.nativeBuildToken, source.nativeReceipt.nativeBuildToken); assert.deepEqual(loaded.credentialVariables, []);
  const wrapper = owned(root, path.join(root, 'node_modules/vize/bin/vize'));
  for (const [label, executable] of [['standalone-version', cli], ['wrapper-version', wrapper]]) {
    const result = command(evidence, label, executable, ['--version'], { cwd: root }); success(result); assert.equal(result.stdout.trim(), 'vize ' + plan.version);
  }
  const sdk = identity(owned(root, path.join(root, 'node_modules', pins.betaSdk.name, pins.betaSdk.relativeExecutable)));
  const tscPath = path.join(root, 'node_modules/.bin/tsc'); owned(root, tscPath); const tsc = identity(tscPath);
  const dispatcher = identity(owned(root, path.join(root, 'node_modules/typescript/lib/tsc.js')));
  const betaModuleResolution = resolveBetaModule(dispatcher, root);
  validateBetaSdkIdentity(sdk, tsc, root, pins, { dispatcher, packages,
    typescriptManifest: read(path.join(root, 'node_modules/typescript/package.json')), moduleResolution: betaModuleResolution });
  for (const [label, executable] of [['public-beta-executable-version', sdk.path], ['public-tsc-command-version', tsc.path]]) {
    const result = command(evidence, label, executable, ['--version'], { cwd: root }); success(result); validateBetaVersion(result, pins);
  }
  const result = { root, packages, loaded, standalone: identity(cli), wrapper: identity(wrapper), addon: identity(addon), betaSdk: sdk, betaTsc: tsc, betaDispatcher: dispatcher, betaModuleResolution,
    betaProfile: { name: pins.betaSdk.name, version: pins.betaSdk.version, versionOutput: pins.betaSdk.versionOutput, boundary: pins.betaProfileBoundary },
    vue: owned(root, path.join(root, 'node_modules/vue')), lock: identity(path.join(root, 'package-lock.json')), flatCoreRootsGuarded: true,
    gitHeadBoundary: 'A present product registry gitHead must equal candidate. Absence stays explicit. Official producer/native receipt binds the Vize image; all direct registry SRIs and installed bytes are observed separately. The beta SDK is not source-attested by the Vize producer.' };
  save(path.join(evidence, 'installed-authentication.json'), result); return result;
}
export const installAndAuthenticate = installCoreAndAuthenticate;
