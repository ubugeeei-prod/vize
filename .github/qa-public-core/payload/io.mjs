import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
export function save(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n');
}
export function identity(file) {
  const realpath = fs.realpathSync(file), stat = fs.statSync(realpath), bytes = fs.readFileSync(realpath);
  assert(stat.isFile());
  return { path: file, realpath, bytes: bytes.length, sha256: sha(bytes), mode: stat.mode & 0o777 };
}
export function owned(root, file) {
  const realpath = fs.realpathSync(file);
  assert(realpath.startsWith(fs.realpathSync(root) + path.sep), 'File must belong to the authenticated consumer');
  return realpath;
}
export function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const name of Object.keys(env)) {
    if (/^(GH_TOKEN|GITHUB_TOKEN|NODE_AUTH_TOKEN|NPM_TOKEN|NPM_CONFIG_.*AUTH.*|CORSA_.*|TSGO_.*|TSRS_.*|VIZE_.*|CORE_PUBLIC_AUTH_RECEIPT(?:_SHA256)?)$/i.test(name)) delete env[name];
  }
  return { ...env, CI: '1', NO_COLOR: '1' };
}
export function decoded(bytes) {
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes ?? Buffer.alloc(0)), error: null }; }
  catch (error) { return { text: Buffer.from(bytes ?? '').toString('utf8'), error: error.message }; }
}
export function command(directory, id, executable, args, options = {}) {
  fs.mkdirSync(directory, { recursive: true });
  const startedAt = new Date().toISOString();
  const result = spawnSync(executable, args, { cwd: options.cwd, env: cleanEnv(options.env), timeout: options.timeout ?? 30000, maxBuffer: 64 * 1024 * 1024 });
  const stdout = Buffer.from(result.stdout ?? ''), stderr = Buffer.from(result.stderr ?? '');
  const out = decoded(stdout), err = decoded(stderr);
  save(path.join(directory, id + '.stdout'), stdout); save(path.join(directory, id + '.stderr'), stderr);
  const row = { executable, args, cwd: options.cwd, startedAt, endedAt: new Date().toISOString(), status: result.status,
    signal: result.signal, error: result.error?.message ?? null, stdout: out.text, stderr: err.text,
    utf8Errors: { stdout: out.error, stderr: err.error },
    stdoutIdentity: { bytes: stdout.length, sha256: sha(stdout) }, stderrIdentity: { bytes: stderr.length, sha256: sha(stderr) } };
  save(path.join(directory, id + '.command.json'), row); return row;
}
export function successful(row) {
  assert.equal(row.error, null); assert.equal(row.signal, null); assert.equal(row.status, 0);
  assert.deepEqual(row.utf8Errors, { stdout: null, stderr: null });
}
export function hydrate(source, destination, newline = null) {
  fs.mkdirSync(destination, { recursive: true });
  for (const item of fs.readdirSync(source, { withFileTypes: true })) {
    const target = path.join(destination, item.name.replace(/\.txt$/, ''));
    if (item.isDirectory()) hydrate(path.join(source, item.name), target, newline);
    else {
      let bytes = fs.readFileSync(path.join(source, item.name));
      if (newline && item.name.endsWith('.vue.txt')) bytes = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n').replaceAll('\n', newline === 'CRLF' ? '\r\n' : '\n'));
      fs.writeFileSync(target, bytes);
    }
  }
}
