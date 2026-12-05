import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {hash, payload, verifyPayload} from './common.mjs';

const [rootArgument, version, ...extra] = process.argv.slice(2);
assert(rootArgument && version && extra.length === 0,
  'usage: node run.mjs FRESH_ROOT EXACT_VERSION (dependencies must already be installed)');
const frozen = verifyPayload();
const root = fs.realpathSync(rootArgument);
assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
const directory = fs.mkdtempSync(path.join(root, `.vize-props-full-${version}-`));
const args = [path.join(payload, 'probe.mjs'), root, version, directory];
fs.writeFileSync(path.join(directory, 'invocation.json'), JSON.stringify({
  rootArgument, root, version, argv: [process.execPath, ...args], frozen,
  publicExecuted: false, qualification: false, started: new Date().toISOString(),
}, null, 2) + '\n');
const stdout = fs.openSync(path.join(directory, 'probe.stdout.bin'), 'wx');
const stderr = fs.openSync(path.join(directory, 'probe.stderr.bin'), 'wx');
let result;
try {
  result = spawnSync(process.execPath, args, {cwd: root, stdio: ['ignore', stdout, stderr], timeout: 10 * 60_000});
} finally {
  fs.closeSync(stdout);
  fs.closeSync(stderr);
}
fs.writeFileSync(path.join(directory, 'process.json'), JSON.stringify({
  status: result.status, signal: result.signal, error: result.error?.message,
  finished: new Date().toISOString(), artifacts: directory,
}, null, 2) + '\n');
const files = {};
function inventory(folder) {
  for (const entry of fs.readdirSync(folder, {withFileTypes: true})) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) inventory(file);
    else if (entry.isFile()) {
      const bytes = fs.readFileSync(file);
      files[path.relative(directory, file)] = {bytes: bytes.length, sha256: hash(bytes)};
    } else throw new Error('unexpected artifact entry: ' + file);
  }
}
inventory(directory);
fs.writeFileSync(path.join(directory, 'artifact-inventory.json'), JSON.stringify({files}, null, 2) + '\n');
console.log(JSON.stringify({artifacts: directory, status: result.status, qualification: false}));
assert.ifError(result.error);
assert.equal(result.signal, null);
process.exitCode = result.status ?? 1;
