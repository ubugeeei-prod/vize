import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { sha } from './validate.mjs';

const token = process.env.GH_TOKEN;
delete process.env.GH_TOKEN; delete process.env.GITHUB_TOKEN;
export function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const name of Object.keys(env)) {
    if (/^(GH_TOKEN|GITHUB_TOKEN|NODE_AUTH_TOKEN|NPM_TOKEN|NPM_CONFIG_.*AUTH.*|CORSA_.*|TSGO_.*|TSRS_.*|VIZE_.*)$/i.test(name)) delete env[name];
  }
  return { ...env, CI: '1', NO_COLOR: '1' };
}
export function identity(file) {
  const realpath = fs.realpathSync(file), stat = fs.statSync(realpath), bytes = fs.readFileSync(realpath);
  assert(stat.isFile());
  return { path: file, realpath, bytes: bytes.length, sha256: sha(bytes), mode: stat.mode & 0o777 };
}
export function owned(root, file) {
  const real = fs.realpathSync(file); assert(real.startsWith(fs.realpathSync(root) + path.sep)); return real;
}
export function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
export function save(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
}
export function command(directory, id, executable, args, options = {}) {
  const startedAt = new Date().toISOString();
  const result = spawnSync(executable, args, { cwd: options.cwd, env: cleanEnv(options.env), encoding: 'utf8', timeout: options.timeout ?? 180000, maxBuffer: 64 * 1024 * 1024 });
  const receipt = { id, executable, args, cwd: options.cwd, startedAt, endedAt: new Date().toISOString(), status: result.status, signal: result.signal, error: result.error?.message ?? null, credentialVariables: Object.keys(cleanEnv(options.env)).filter(k => /^(GH_TOKEN|GITHUB_TOKEN|NODE_AUTH_TOKEN|NPM_TOKEN)$/.test(k)) };
  save(path.join(directory, id + '.stdout'), result.stdout ?? ''); save(path.join(directory, id + '.stderr'), result.stderr ?? ''); save(path.join(directory, id + '.command.json'), receipt);
  console.log(JSON.stringify(receipt)); return { ...receipt, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}
export function success(result) { assert.equal(result.error, null); assert.equal(result.signal, null); assert.equal(result.status, 0); }
export async function github(endpoint, file) {
  assert(endpoint.startsWith('repos/ubugeeei-prod/vize/'));
  const response = await fetch('https://api.github.com/' + endpoint, { headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' }, signal: AbortSignal.timeout(60000), redirect: 'error' });
  const body = await response.text(); save(file, body); save(file + '.http.json', { status: response.status, date: response.headers.get('date'), endpoint, sha256: sha(body) });
  assert.equal(response.status, 200); return JSON.parse(body);
}
export async function download(url, file, maxBytes, githubArchive = false) {
  let response;
  if (githubArchive) {
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/ubugeeei-prod\/vize\/actions\/artifacts\/[1-9]\d*\/zip$/);
    const initial = await fetch(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' }, redirect: 'manual', signal: AbortSignal.timeout(60000) });
    assert.equal(initial.status, 302); url = initial.headers.get('location');
    const signed = new URL(url); assert.equal(signed.protocol, 'https:');
    assert(signed.hostname.endsWith('.blob.core.windows.net') || signed.hostname.endsWith('.githubusercontent.com'));
    await initial.body?.cancel();
  } else {
    const registry = new URL(url); assert.equal(registry.protocol, 'https:'); assert.equal(registry.hostname, 'registry.npmjs.org'); assert.equal(registry.username, ''); assert.equal(registry.password, '');
  }
  response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(180000) }); assert.equal(response.status, 200);
  const chunks = []; let length = 0;
  for await (const chunk of response.body) { length += chunk.length; assert(length <= maxBytes); chunks.push(chunk); }
  const bytes = Buffer.concat(chunks); save(file, ''); fs.writeFileSync(file, bytes); return bytes;
}
export function unpack(scripts, directory, id, kind, archive, destination) {
  const inventory = path.join(directory, id + '.members.json');
  success(command(directory, id, 'python3', ['-B', path.join(scripts, 'archive.py'), kind, archive, destination, inventory]));
  return read(inventory);
}
