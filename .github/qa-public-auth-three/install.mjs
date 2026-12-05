import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { command, success, download, read, save, identity, owned, unpack } from './io.mjs';
import { productNames, sha, registryUrl, validateRegistry, verifySri, linuxX64Elf } from './validate.mjs';

export async function installAndAuthenticate(scripts, evidence, root, plan, pins, source) {
  const dependencies = { vize: plan.version, '@vizejs/native': plan.version, '@vizejs/native-linux-x64-gnu': plan.version, vue: '3.5.45', '@typescript/typescript-linux-x64': '7.0.2' };
  save(path.join(root, 'package.json'), { name: 'vize-independent-public-consumer', private: true, version: '0.0.0', type: 'module', dependencies });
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
    const label = name.replaceAll('/', '_').replace('@', '');
    const packageRoot = path.join(root, 'node_modules', name);
    // The frozen call69 runner requires these exact flat roots. Guard them, never rewrite it.
    assert(fs.lstatSync(packageRoot).isDirectory() && !fs.lstatSync(packageRoot).isSymbolicLink());
    owned(root, packageRoot);
    const manifest = read(path.join(packageRoot, 'package.json'));
    assert.equal(manifest.name, name); assert.equal(manifest.version, version);
    const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`, { redirect: 'error', signal: AbortSignal.timeout(60000), headers: { accept: 'application/json', 'cache-control': 'no-cache' } });
    const text = await response.text(); save(path.join(evidence, label + '.registry.json'), text);
    save(path.join(evidence, label + '.registry.http.json'), { status: response.status, date: response.headers.get('date'), sha256: sha(text) }); assert.equal(response.status, 200);
    const metadata = JSON.parse(text);
    // Only product gitHead is bound to this release candidate; Vue/stock SDK have their own upstream histories.
    const checked = productNames.includes(name) ? metadata : { ...metadata, gitHead: undefined };
    validateRegistry(checked, lock.packages['node_modules/' + name], name, version, plan.registryObservedIntegrity[name], plan.candidate);
    const archive = path.join(evidence, label + '.tgz');
    const tar = await download(metadata.dist.tarball, archive, 256 * 1024 * 1024); verifySri(tar, metadata.dist.integrity);
    const destination = path.join(evidence, label + '-tar');
    const members = unpack(scripts, evidence, label + '-tar', 'tar', archive, destination);
    const fileRows = members.filter(r => !r.directory);
    assert(fileRows.length > 0);
    const installedMembers = [];
    for (const row of fileRows) {
      assert(row.path.startsWith('package/')); const relative = row.path.slice('package/'.length); assert(relative);
      const target = path.join(packageRoot, relative); owned(packageRoot, target);
      assert(fs.lstatSync(target).isFile());
      const actual = identity(target); assert.equal(actual.bytes, row.bytes); assert.equal(actual.sha256, row.sha256);
      if (name === '@vizejs/native-linux-x64-gnu' && relative === 'vize') { assert.equal(row.mode, 0o755); assert.equal(actual.mode, 0o755); }
      installedMembers.push({ member: row.path, tarMode: row.mode, installed: actual });
    }
    assert.equal(fileRows.filter(r => r.path === 'package/package.json').length, 1);
    packages[name] = { manifest: identity(path.join(packageRoot, 'package.json')), version, registryMetadataSha256: sha(text), archive: identity(archive), integrity: metadata.dist.integrity, gitHead: metadata.gitHead ?? null, installedMembers };
  }
  const platform = path.join(root, 'node_modules/@vizejs/native-linux-x64-gnu');
  const cli = owned(platform, path.join(platform, 'vize'));
  const addon = owned(platform, require.resolve('@vizejs/native-linux-x64-gnu'));
  const nativePackage = path.join(root, 'node_modules/@vizejs/native');
  owned(nativePackage, require.resolve('@vizejs/native'));
  assert.equal(path.dirname(addon), fs.realpathSync(platform)); assert(addon.endsWith('.node'));
  assert.equal(identity(cli).sha256, source.cli.sha256); assert.equal(identity(cli).bytes, source.cli.bytes);
  assert.equal(identity(addon).sha256, source.nativeReceipt.sha256); assert.equal(identity(addon).bytes, source.nativeReceipt.bytes);
  linuxX64Elf(fs.readFileSync(cli)); linuxX64Elf(fs.readFileSync(addon));
  const actualProvider = path.join(evidence, 'loaded-public-napi.json');
  success(command(evidence, 'load-actual-public-napi', process.execPath, [path.join(scripts, 'inspect-installed.mjs'), root, actualProvider], { cwd: root }));
  const loaded = read(actualProvider); assert.equal(loaded.images[0].sha256, source.nativeReceipt.sha256); assert.equal(loaded.platformNode, addon);
  assert.equal(loaded.nativeBuildToken, source.nativeReceipt.nativeBuildToken); assert.deepEqual(loaded.credentialVariables, []);
  const wrapper = owned(root, path.join(root, 'node_modules/vize/bin/vize'));
  for (const [label, executable] of [['standalone-version', cli], ['wrapper-version', wrapper]]) {
    const result = command(evidence, label, executable, ['--version'], { cwd: root }); success(result); assert.equal(result.stdout.trim(), 'vize ' + plan.version);
  }
  const sdk = owned(root, path.join(root, 'node_modules/@typescript/typescript-linux-x64/lib/tsc'));
  assert.equal(identity(sdk).sha256, pins.stockSdkSha256);
  const version = command(evidence, 'default-sdk-version', sdk, ['--version'], { cwd: root }); success(version); assert.equal(version.stdout.trim(), 'Version 7.0.2');
  const result = { root, packages, loaded, standalone: identity(cli), wrapper: identity(wrapper), addon: identity(addon), stockSdk: identity(sdk), vue: owned(root, path.join(root, 'node_modules/vue')), lock: identity(path.join(root, 'package-lock.json')), flatCall69RootsGuarded: true,
    gitHeadBoundary: 'A present product registry gitHead must equal candidate. Absence is recorded explicitly; source association then relies on the actual official producer record/native receipt and reviewed consumer plan, not an invented official SRI field.' };
  save(path.join(evidence, 'installed-authentication.json'), result); return result;
}
