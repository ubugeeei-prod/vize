import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const [root, providerRoot, output] = process.argv.slice(2);
const require = createRequire(path.join(root, 'package.json'));
const { chromium } = require('playwright');
const binary = fs.realpathSync(chromium.executablePath()), stat = fs.statSync(binary);
assert(binary.startsWith(fs.realpathSync(providerRoot) + path.sep)); assert(stat.isFile());
const processResult = spawnSync(binary, ['--version'], { encoding: 'utf8', timeout: 10000 });
assert.ifError(processResult.error); assert.equal(processResult.status, 0); assert.equal(processResult.signal, null);
fs.writeFileSync(output, JSON.stringify({ package: 'playwright', version: require('playwright/package.json').version, executable: binary, bytes: stat.size,
  sha256: createHash('sha256').update(fs.readFileSync(binary)).digest('hex'), versionProcess: processResult,
  boundary: 'Normal Playwright package-selected Chromium provider; no source-built Vize or SDK. Browser package archive/source provenance is separate from official Vize producer custody.' }, null, 2) + '\n');
