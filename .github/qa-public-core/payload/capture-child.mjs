import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { cleanEnv, decoded, save, sha } from './io.mjs';

let sequence = 0;
const directory = process.env.QA_CAPTURE_DIR;
assert(directory, 'Raw child evidence directory is mandatory');
fs.mkdirSync(directory, { recursive: true });
export function captureSpawn(executable, args, options = {}) {
  const startedAt = new Date().toISOString(), id = `child-${++sequence}`;
  const raw = spawnSync(executable, args, { ...options, encoding: undefined, env: cleanEnv(options.env), timeout: 30000, maxBuffer: 64 * 1024 * 1024 });
  const stdout = Buffer.from(raw.stdout ?? ''), stderr = Buffer.from(raw.stderr ?? ''), out = decoded(stdout), err = decoded(stderr);
  save(path.join(directory, id + '.stdout.bin'), stdout); save(path.join(directory, id + '.stderr.bin'), stderr);
  save(path.join(directory, id + '.json'), { command: executable, args, cwd: options.cwd, startedAt, endedAt: new Date().toISOString(),
    status: raw.status, signal: raw.signal, error: raw.error?.message ?? null, stdout: out.text, stderr: err.text,
    stdoutIdentity: { bytes: stdout.length, sha256: sha(stdout) }, stderrIdentity: { bytes: stderr.length, sha256: sha(stderr) },
    utf8Errors: { stdout: out.error, stderr: err.error } });
  return { ...raw, stdout: out.text, stderr: err.text, captureUtf8Errors: { stdout: out.error, stderr: err.error } };
}
export function observePacket(label, result, expected) {
  let actual = null, parseError = null;
  try { actual = JSON.parse(result.stdout); } catch (error) { parseError = error.message; }
  const expectedStatus = expected.some(row => row.errorCount > 0) ? 1 : 0;
  const packetFileInventoryMatches = Array.isArray(actual) && isDeepStrictEqual(actual.map(row => row?.file), expected.map(row => row.file));
  const executionHealthy = !result.error && result.signal === null && [0, 1].includes(result.status) && result.stderr === ''
    && result.captureUtf8Errors.stdout === null && result.captureUtf8Errors.stderr === null && parseError === null && packetFileInventoryMatches;
  save(path.join(directory, `${label}.comparison.json`), { state: 'public-fixed-observation', acceptance: null,
    executionHealthy, packetFileInventoryMatches, status: result.status, signal: result.signal, error: result.error?.message ?? null,
    stderr: result.stderr, expectedStatus, parseError, actual, expected,
    fixedMatches: executionHealthy && result.status === expectedStatus && isDeepStrictEqual(actual, expected) });
}
