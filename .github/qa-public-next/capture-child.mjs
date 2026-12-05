import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

let sequence = 0;
const directory = process.env.QA_CAPTURE_DIR;
assert(directory, 'Raw child evidence directory is mandatory');
fs.mkdirSync(directory, { recursive: true });
const save = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + '\n');
export function captureSpawn(command, args, options = {}) {
  const env = { ...process.env, ...options.env };
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  const startedAt = new Date().toISOString();
  const result = spawnSync(command, args, { timeout: 240000, maxBuffer: 32 * 1024 * 1024, ...options, env });
  save(`child-${++sequence}.json`, {
    command, args, cwd: options.cwd, startedAt, endedAt: new Date().toISOString(),
    status: result.status, signal: result.signal, error: result.error?.message ?? null,
    stdout: result.stdout?.toString() ?? '', stderr: result.stderr?.toString() ?? '',
  });
  return result;
}
export function observePacket(label, result, expected) {
  let actual = null, parseError = null;
  try { actual = JSON.parse(result.stdout); } catch (error) { parseError = error.message; }
  const expectedStatus = expected.some(row => row.errorCount > 0) ? 1 : 0;
  const packetFileInventoryMatches = Array.isArray(actual) && isDeepStrictEqual(actual.map(row => row?.file), expected.map(row => row.file));
  const executionHealthy = !result.error && result.signal === null && [0, 1].includes(result.status) && result.stderr === '' && parseError === null && packetFileInventoryMatches;
  save(`${label}.comparison.json`, {
    state: 'raw-observation-only', acceptance: null, beforeVector: null,
    executionHealthy, packetFileInventoryMatches, status: result.status, expectedStatus, parseError, actual, expected,
    fixedMatches: executionHealthy && result.status === expectedStatus && isDeepStrictEqual(actual, expected),
  });
}
