import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

delete process.env.GH_TOKEN; delete process.env.GITHUB_TOKEN;
const [consumer, output, browserInstalled] = process.argv.slice(2);
const root = fs.realpathSync(consumer), require = createRequire(path.join(root, 'package.json'));
const hash = data => createHash('sha256').update(data).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function identity(file, inside = true) {
  const realpath = fs.realpathSync(file); if (inside) assert(realpath.startsWith(root + path.sep));
  const data = fs.readFileSync(realpath); return { path: inside ? path.relative(root, file) : file, realpath, bytes: data.length, sha256: hash(data) };
}
const lock = read(path.join(root, 'package-lock.json'));
const versions = { '@vizejs/nuxt': '0.843.0', nuxt: '3.19.3', vue: '3.5.43', '@playwright/test': '1.65.0', playwright: '1.65.0', 'playwright-core': '1.65.0', '@nuxt/cli': '3.29.0' };
for (const [name, version] of Object.entries(versions)) {
  assert.equal(read(path.join(root, 'node_modules', name, 'package.json')).version, version, name);
  const entry = lock.packages['node_modules/' + name]; assert.equal(entry.version, version); assert.equal(entry.link, undefined);
  assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//); assert.match(entry.integrity, /^sha512-/);
}
const products = Object.entries(lock.packages).filter(([location]) => /(?:^|\/)node_modules\/(?:vize|@vizejs\/[^/]+)$/.test(location));
assert(products.length > 0);
for (const [location, entry] of products) { assert.equal(entry.version, '0.843.0', location); assert.equal(entry.link, undefined); assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//); assert.match(entry.integrity, /^sha512-/); }
for (const [location, entry] of Object.entries(lock.packages).filter(([location]) => /(?:^|\/)node_modules\/@nuxt\/cli$/.test(location))) assert.equal(entry.version, '3.29.0', location);
const sdk = path.join(root, 'node_modules/@vizejs/nuxt'), sdkFiles = [];
function walk(directory) {
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, item.name);
    if (item.isDirectory()) walk(file); else sdkFiles.push(identity(file));
  }
}
walk(sdk); sdkFiles.sort((a, b) => a.path.localeCompare(b.path));
const native = require('@vizejs/native'); assert.equal(typeof native.compileSfc, 'function');
const nativeImages = Object.keys(require.cache).filter(file => file.endsWith('.node')).map(file => identity(file)); assert(nativeImages.length > 0);
const playwrightCli = identity(path.join(root, 'node_modules/.bin/playwright'));
const executable = require('@playwright/test').chromium.executablePath();
const browser = browserInstalled === 'true' ? identity(executable, false) : { expectedExecutable: executable, installed: false };
const result = { versions, packageLock: identity(path.join(root, 'package-lock.json')), products: products.map(([location, entry]) => ({ location, version: entry.version, resolved: entry.resolved, integrity: entry.integrity })), sdkFiles, sdkTreeSha256: hash(JSON.stringify(sdkFiles.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })))), nativeEntry: identity(require.resolve('@vizejs/native')), nativeImages, playwrightCli, nuxtCli: identity(path.join(root, 'node_modules/nuxt/bin/nuxt.mjs')), browser, scope: 'Available genuine public graph inspected in an independent process; stock mode does not thereby activate the public Nuxt module.' };
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
