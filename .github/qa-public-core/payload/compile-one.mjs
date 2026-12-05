import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { serialize } from 'node:v8';
import { identity, owned, read, save, sha } from './io.mjs';

const [root, inputFile, outputFile, version] = process.argv.slice(2);
const input = read(inputFile), packet = { id: input.id, sourceSha256: sha(input.source), options: input.options,
  worker: { node: process.version, platform: process.platform, arch: process.arch, pid: process.pid, parentPid: process.ppid }, result: null, error: null };
try {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const require = createRequire(path.join(root, 'package.json'));
  for (const name of ['vize', '@vizejs/native', '@vizejs/native-linux-x64-gnu']) assert.equal(read(path.join(root, 'node_modules', name, 'package.json')).version, version);
  const native = require('@vizejs/native'); assert.equal(typeof native.compileSfc, 'function');
  packet.loadedImages = Object.keys(require.cache).filter(file => file.endsWith('.node')).map(file => identity(owned(root, file)));
  assert.equal(packet.loadedImages.length, 1);
  packet.nativeEntry = identity(owned(root, require.resolve('@vizejs/native')));
  packet.result = native.compileSfc(input.source, input.options);
  const bytes = serialize(packet.result), file = outputFile.replace(/\.json$/, '.v8');
  fs.writeFileSync(file, bytes); packet.losslessV8 = { file: path.basename(file), bytes: bytes.length, sha256: sha(bytes) };
} catch (error) { packet.error = { message: error.message, stack: error.stack }; }
save(outputFile, packet);
