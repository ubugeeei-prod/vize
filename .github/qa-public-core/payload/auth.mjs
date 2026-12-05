import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { command, identity, owned, read, save, sha, successful } from './io.mjs';

export const betaSdk = { name: '@typescript/typescript-linux-x64', version: '7.1.0-beta',
  bytes: 24522912, sha256: 'a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70',
  upstreamGitHead: '3e9236361fa97a9e6c685f4833ac457ae2d8c50a' };
export function dependencies(version) {
  return { vize: version, '@vizejs/native': version, '@vizejs/native-linux-x64-gnu': version,
    vue: '3.5.45', '@vue/compiler-ssr': '3.5.45', '@vue/server-renderer': '3.5.45',
    typescript: '7.1.0-beta', '@typescript/typescript-linux-x64': '7.1.0-beta', lightningcss: '1.33.0' };
}
function sameIdentity(actual, expected, label) {
  assert(expected, label + ': external identity required');
  assert.equal(actual.realpath, expected.realpath, label); assert.equal(actual.sha256, expected.sha256, label); assert.equal(actual.bytes, expected.bytes, label);
  assert.equal(actual.mode, expected.mode, label);
}
// Pure metadata validation shared by the outer installer and this child gate.
export function validateBetaCommandTopology({ root, sdk, command, dispatcher, typescriptManifest, packages, moduleResolution }) {
  assert(path.isAbsolute(root) && path.resolve(root) === root);
  assert.equal(typescriptManifest.name, 'typescript'); assert.equal(typescriptManifest.version, betaSdk.version);
  const declaredCommand = typescriptManifest.bin?.tsc;
  assert(declaredCommand === './bin/tsc' || declaredCommand === 'bin/tsc', 'Use the normal public typescript command mapping');
  const commandMember = declaredCommand === './bin/tsc' ? 'bin/tsc' : declaredCommand;
  function member(actual, name, relative) {
    assert.equal(actual.realpath, path.join(root, 'node_modules', name, relative), 'Canonical direct package member required');
    assert.match(actual.sha256, /^[a-f0-9]{64}$/); assert(Number.isSafeInteger(actual.bytes) && actual.bytes > 0);
    const pkg = packages[name]; assert.equal(pkg.version, betaSdk.version);
    const found = pkg.installedMembers.filter(row => row.member === 'package/' + relative);
    assert.equal(found.length, 1, 'Exactly one externally authenticated tar member required');
    sameIdentity(actual, found[0].installed, name + '/' + relative);
  }
  member(sdk, betaSdk.name, 'lib/tsc'); member(command, 'typescript', commandMember); member(dispatcher, 'typescript', 'lib/tsc.js');
  assert.equal(sdk.sha256, betaSdk.sha256); assert.equal(sdk.bytes, betaSdk.bytes); assert.equal(sdk.mode, 0o755);
  assert.equal(command.path, path.join(root, 'node_modules/.bin/tsc')); assert.equal(command.mode, 0o755);
  assert.notEqual(command.realpath, sdk.realpath, 'The JS command and platform executable have distinct identities');
  assert.equal(moduleResolution.request, betaSdk.name + '/lib/tsc'); assert.equal(moduleResolution.from, dispatcher.realpath);
  if (moduleResolution.supported) { assert.equal(moduleResolution.supported, true); assert.equal(moduleResolution.resolved, sdk.realpath); assert.equal(moduleResolution.errorCode, null); }
  else { assert.equal(moduleResolution.supported, false); assert.equal(moduleResolution.resolved, null); assert.equal(moduleResolution.errorCode, 'ERR_PACKAGE_PATH_NOT_EXPORTED'); }
  return { executable: sdk, command, dispatcher, moduleResolution };
}
export function resolveBetaModule(dispatcher, root) {
  const request = betaSdk.name + '/lib/tsc', from = dispatcher.realpath;
  try { return { request, from, supported: true, resolved: owned(root, createRequire(from).resolve(request)), errorCode: null }; }
  catch (error) {
    assert.equal(error.code, 'ERR_PACKAGE_PATH_NOT_EXPORTED', 'Only a declared package export boundary may prevent normal subpath resolution');
    return { request, from, supported: false, resolved: null, errorCode: error.code };
  }
}
export function authenticate(rootArgument, version, output, pins) {
  assert.equal(process.version, 'v24.14.0'); assert.equal(process.platform, 'linux'); assert.equal(process.arch, 'x64');
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Hosted authenticated consumer only');
  assert(process.env.RUNNER_TEMP); const root = fs.realpathSync(rootArgument);
  assert(root.startsWith(fs.realpathSync(process.env.RUNNER_TEMP) + path.sep));
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const authFile = process.env.CORE_PUBLIC_AUTH_RECEIPT, authSha256 = process.env.CORE_PUBLIC_AUTH_RECEIPT_SHA256;
  assert(authFile); assert.match(authSha256 ?? '', /^[a-f0-9]{64}$/);
  const authBytes = fs.readFileSync(authFile); assert(authBytes.length < 16 * 1024 * 1024); assert.equal(sha(authBytes), authSha256);
  const auth = JSON.parse(authBytes);
  assert.equal(auth.schema, 'vize.public-artifact-authentication.v1'); assert.equal(auth.authAccepted, true);
  assert.equal(auth.version, version); assert.match(auth.candidate, /^[a-f0-9]{40}$/); assert.match(auth.source, /^[a-f0-9]{40}$/); assert.match(auth.planSha256, /^[a-f0-9]{64}$/);
  assert.equal(auth.productBuilt, false);
  const source = auth.sourceAuthentication, installed = auth.installedAuthentication;
  assert.equal(source.tag, auth.candidate); assert.equal(source.soleParent, auth.source); assert.equal(source.tagReference.reference, `refs/tags/v${version}`); assert.equal(source.tagReference.commit, auth.candidate);
  assert.equal(source.ancestorGatePassed, true);
  const ancestors = Object.values(source.requiredAncestors);
  for (const merge of Object.values(pins.requiredAncestors)) assert(ancestors.includes(merge), 'Missing core source ancestry in caller authentication: ' + merge);
  assert.equal(source.nativeReceipt.schema, 'vize.nativeBuildReceipt.v1'); assert.equal(source.nativeReceipt.source, auth.candidate); assert.equal(source.nativeReceipt.releaseVersion, version);
  assert.equal(source.nativeReceipt.rustTarget, 'x86_64-unknown-linux-gnu'); assert.match(source.nativeReceipt.sha256, /^[a-f0-9]{64}$/); assert.match(source.nativeReceipt.nativeBuildToken, /^[a-f0-9]{32}$/);
  assert.equal(fs.realpathSync(installed.root), root);
  const lock = read(path.join(root, 'package-lock.json'));
  sameIdentity(identity(path.join(root, 'package-lock.json')), installed.lock, 'Authenticated lock');
  const packageIdentities = {};
  for (const [name, expectedVersion] of Object.entries(dependencies(version))) {
    const directory = path.join(root, 'node_modules', name), manifestFile = path.join(directory, 'package.json');
    assert(fs.lstatSync(directory).isDirectory() && !fs.lstatSync(directory).isSymbolicLink()); owned(root, directory);
    const manifest = read(manifestFile), external = installed.packages[name];
    assert.equal(manifest.name, name); assert.equal(manifest.version, expectedVersion); assert.equal(external.version, expectedVersion);
    sameIdentity(identity(manifestFile), external.manifest, name + ' manifest');
    const row = lock.packages['node_modules/' + name]; assert.equal(row.version, expectedVersion); assert.equal(row.link, undefined);
    assert.match(row.resolved, /^https:\/\/registry\.npmjs\.org\//); assert.match(row.integrity, /^sha512-/); assert.equal(row.integrity, external.integrity);
    packageIdentities[name] = { manifest: identity(manifestFile), version: expectedVersion, resolved: row.resolved, integrity: row.integrity };
  }
  for (const [location, row] of Object.entries(lock.packages)) if (/(?:^|\/)node_modules\/(?:vize|@vizejs\/[^/]+)$/.test(location)) {
    assert.equal(row.version, version, location); assert.equal(row.link, undefined); assert.match(row.resolved, /^https:\/\/registry\.npmjs\.org\//); assert.match(row.integrity, /^sha512-/);
  }
  const require = createRequire(path.join(root, 'package.json')), native = require('@vizejs/native'); assert.equal(typeof native.compileSfc, 'function');
  const loadedImages = Object.keys(require.cache).filter(file => file.endsWith('.node')).map(file => identity(owned(root, file)));
  assert.equal(loadedImages.length, 1); sameIdentity(loadedImages[0], installed.addon, 'Actual loaded NAPI');
  assert.equal(loadedImages[0].sha256, source.nativeReceipt.sha256); assert.equal(loadedImages[0].bytes, source.nativeReceipt.bytes);
  const cliFile = path.join(root, 'node_modules/.bin/vize'); owned(root, cliFile);
  const cli = identity(cliFile); sameIdentity(cli, installed.wrapper, 'Public Node CLI wrapper');
  const cliVersion = command(output, 'public-cli-version', cli.realpath, ['--version'], { cwd: root }); successful(cliVersion); assert.equal(cliVersion.stderr, ''); assert.equal(cliVersion.stdout.trim(), 'vize ' + version);
  const sdk = identity(owned(root, path.join(root, 'node_modules', betaSdk.name, 'lib/tsc')));
  const tscFile = path.join(root, 'node_modules/.bin/tsc'); owned(root, tscFile); const tsc = identity(tscFile);
  const dispatcher = identity(owned(root, path.join(root, 'node_modules/typescript/lib/tsc.js')));
  const moduleResolution = resolveBetaModule(dispatcher, root);
  validateBetaCommandTopology({ root, sdk, command: tsc, dispatcher, packages: installed.packages,
    typescriptManifest: read(path.join(root, 'node_modules/typescript/package.json')), moduleResolution });
  const sdkVersion = command(output, 'public-beta-executable-version', sdk.realpath, ['--version'], { cwd: root }); successful(sdkVersion); assert.equal(sdkVersion.stdout, 'Version 7.1.0-beta\n'); assert.equal(sdkVersion.stderr, '');
  const tscVersion = command(output, 'public-tsc-command-version', path.join(root, 'node_modules/.bin/tsc'), ['--version'], { cwd: root }); successful(tscVersion); assert.equal(tscVersion.stdout, sdkVersion.stdout); assert.equal(tscVersion.stderr, '');
  const moduleAncestors = Object.fromEntries(['vue', '@vue/compiler-ssr', '@vue/server-renderer', 'lightningcss', '@vizejs/native'].map(name => [name, owned(root, require.resolve(name))]));
  moduleAncestors.typescriptManifest = owned(root, path.join(root, 'node_modules/typescript/package.json'));
  const result = { root, version, candidate: auth.candidate, source: auth.source, runner: { node: process.version, platform: process.platform, arch: process.arch }, authReceipt: { path: authFile, sha256: authSha256 },
    sourceAuthentication: { tagReference: source.tagReference, soleParent: source.soleParent, requiredAncestors: pins.requiredAncestors, nativeReceipt: source.nativeReceipt },
    packages: packageIdentities, lock: identity(path.join(root, 'package-lock.json')), cli, loadedImages,
    standardPublicBeta: { package: betaSdk.name, version: betaSdk.version, executable: sdk, command: tsc, dispatcher, moduleResolution, versionOutput: sdkVersion.stdout,
      profileBoundary: 'Standard published NPM7.1.0-beta executable; separate from default7.0.2 and custom Go77dd/04 source qualification. No OS per-process SDK capture is claimed.' }, moduleAncestors,
    callerBoundary: 'The reviewed outer caller authenticates official producer/normal registry archives and performs GitHub ancestry queries. This payload validates that receipt, actual installed identities and public behavior; it does not independently source-attest JavaScript wrappers or approve a source Full/cut.' };
  save(path.join(output, 'caller-authentication.json'), authBytes); save(path.join(output, 'runtime-identity.json'), result);
  return result;
}
export function recheck(authentication) {
  for (const file of [authentication.cli, authentication.loadedImages[0], authentication.standardPublicBeta.executable, authentication.standardPublicBeta.command, authentication.standardPublicBeta.dispatcher, authentication.lock,
    ...Object.values(authentication.packages).map(row => row.manifest)]) sameIdentity(identity(file.path), file, 'Post-execution installed identity');
}
