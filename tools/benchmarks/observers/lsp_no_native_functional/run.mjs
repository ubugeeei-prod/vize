import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { catalog, harness, rustcFeatures, sameImage, suite } from './contract.mjs';

const binding = JSON.parse(fs.readFileSync(new URL('./bindings.json', import.meta.url), 'utf8'));
const [sourceArgument, outputArgument] = process.argv.slice(2);
assert(sourceArgument && outputArgument && process.argv.length === 4);
const source = fs.realpathSync(sourceArgument);
const output = path.resolve(outputArgument);
assert(output !== source && !output.startsWith(source + path.sep), 'evidence stays outside source');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.mkdirSync(output); // Exclusive leaf: never overwrite an earlier partial attempt.
const manifest = { qualified: false, functional_complete: false, binding, phases: {}, errors: [], scope: 'Maestro no-native library only; no public whole-product/backend/performance qualification' };
const reached = new Map();
const journalFd = fs.openSync(path.join(output, 'journal.jsonl'), 'ax');
function writeAll(fd, value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  for (let offset = 0; offset < bytes.length;) { const count = fs.writeSync(fd, bytes, offset, bytes.length - offset); assert(count > 0, 'zero-byte write'); offset += count; }
}
function syncDirectory() { const fd = fs.openSync(output, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
function journal(value) {
  writeAll(journalFd, JSON.stringify(value) + '\n');
  fs.fsyncSync(journalFd);
}
function save() {
  const file = path.join(output, 'manifest.json');
  const fd = fs.openSync(file, 'w');
  try { writeAll(fd, JSON.stringify(manifest, null, 2) + '\n'); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  syncDirectory();
  journal({ kind: 'manifest', bytes: fs.statSync(file).size, complete: manifest.functional_complete, qualified: false });
}
function metadata(command, args) {
  const result = spawnSync(command, args, { cwd: source, encoding: 'utf8' });
  assert.equal(result.status, 0, `${command}: ${result.stderr}`);
  return result.stdout.trim();
}
function receipt(file) {
  assert(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink());
  const physical = fs.realpathSync(file);
  const fd = fs.openSync(physical, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const before = fs.fstatSync(fd, { bigint: true });
    const hash = createHash('sha256');
    const buffer = Buffer.alloc(1024 * 1024);
    let bytes = 0;
    for (;;) { const count = fs.readSync(fd, buffer, 0, buffer.length, null); if (!count) break; hash.update(buffer.subarray(0, count)); bytes += count; }
    const after = fs.fstatSync(fd, { bigint: true });
    for (const key of ['dev', 'ino', 'size', 'mode', 'mtimeNs', 'ctimeNs']) assert.equal(after[key], before[key]);
    assert.equal(BigInt(bytes), before.size);
    return { path: physical, bytes, sha256: hash.digest('hex'), dev: String(before.dev), ino: String(before.ino), mode: String(before.mode), mtimeNs: String(before.mtimeNs), ctimeNs: String(before.ctimeNs) };
  } finally { fs.closeSync(fd); }
}
function imageReceipt(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const header = Buffer.alloc(64); assert.equal(fs.readSync(fd, header, 0, header.length, 0), 64);
    assert.equal(header.subarray(0, 4).toString('hex'), '7f454c46');
    assert.equal(header[4], 2); assert.equal(header[5], 1); assert.equal(header.readUInt16LE(18), 62);
    assert([2, 3].includes(header.readUInt16LE(16)));
  } finally { fs.closeSync(fd); }
  const value = receipt(file); assert((BigInt(value.mode) & 0o111n) !== 0n, 'executable regular harness'); return value;
}
function sourceWitness() {
  assert.equal(metadata('git', ['rev-parse', 'HEAD']), binding.source_merge);
  assert.equal(metadata('git', ['rev-parse', 'HEAD^{tree}']), binding.source_tree);
  assert.equal(metadata('git', ['diff', '--name-only', 'HEAD']), '');
  return binding.source_files.map((expected) => {
    const value = receipt(path.join(source, expected.path));
    assert.equal(value.bytes, expected.bytes, expected.path);
    assert.equal(value.sha256, expected.sha256, expected.path);
    return value;
  });
}
async function capture(label, args) {
  const files = ['stdout', 'stderr'].map((stream) => {
    const file = path.join(output, `${label}.${stream}`);
    const fd = fs.openSync(file, 'wx');
    fs.fsyncSync(fd); syncDirectory();
    const initial = receipt(file);
    const item = { file, fd, initial, bytes: 0, hash: createHash('sha256') };
    reached.set(file, { ...initial, file, sealed: false });
    journal({ kind: 'reached', label, stream, ...initial });
    return item;
  });
  manifest.phases[label] = { args: ['cargo', ...args], reached: true, complete: false }; save();
  const child = spawn('cargo', args, { cwd: source, env: { ...process.env, GITHUB_SHA: binding.source_merge }, stdio: ['ignore', 'pipe', 'pipe'] });
  manifest.phases[label].pid = child.pid ?? null;
  journal({ kind: 'spawned', label, pid: child.pid ?? null }); save();
  let streamError;
  for (const [index, stream] of [child.stdout, child.stderr].entries()) stream.on('data', (chunk) => {
    const item = files[index];
    try {
      writeAll(item.fd, chunk); fs.fsyncSync(item.fd); item.bytes += chunk.length; item.hash.update(chunk);
      const actual = fs.lstatSync(item.file, { bigint: true });
      assert.equal(String(actual.dev), item.initial.dev); assert.equal(String(actual.ino), item.initial.ino);
      const prefix = { file: item.file, path: item.initial.path, dev: item.initial.dev, ino: item.initial.ino, bytes: item.bytes, sha256: item.hash.copy().digest('hex'), sealed: false };
      reached.set(item.file, prefix); journal({ kind: 'prefix', ...prefix });
    } catch (error) { streamError ??= error; }
  });
  const outcome = await new Promise((resolve) => {
    let spawnError;
    child.once('error', (error) => { spawnError = String(error); });
    child.once('close', (code, signal) => resolve({ code, signal, spawnError: spawnError ?? null }));
  });
  for (const item of files) {
    fs.fsyncSync(item.fd); fs.closeSync(item.fd);
    const value = receipt(item.file);
    assert.equal(value.dev, item.initial.dev); assert.equal(value.ino, item.initial.ino);
    assert.equal(value.bytes, item.bytes); assert.equal(value.sha256, item.hash.digest('hex'));
    reached.set(item.file, { ...value, file: item.file, sealed: true }); journal({ kind: 'sealed', ...value });
  }
  Object.assign(manifest.phases[label], outcome, { complete: !streamError && outcome.code === 0 && !outcome.signal && !outcome.spawnError }); save();
  if (streamError) throw streamError;
  assert.equal(outcome.code, 0, `${label} failed`); assert.equal(outcome.signal, null); assert.equal(outcome.spawnError, null);
  return { stdout: files[0].file, stderr: files[1].file };
}
let image;
let workComplete = false;
save();
try {
  assert.equal(process.version, 'v24.14.0');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1', 'one first campaign attempt only');
  manifest.driver_sha = process.env.GITHUB_SHA; manifest.cargo_source_context_sha = binding.source_merge;
  assert.match(metadata('rustc', ['--version']), /^rustc 1\.100\.0 /u);
  assert.equal(process.env.VIZE_TEST_DISABLE_TSGO, '1', 'same source-library runtime envelope as owning Rust cohort');
  assert(process.env.CARGO_TARGET_DIR && path.isAbsolute(process.env.CARGO_TARGET_DIR));
  assert(!fs.existsSync(process.env.CARGO_TARGET_DIR), 'fresh isolated target directory');
  manifest.environment = Object.fromEntries(['CARGO_TARGET_DIR', 'CARGO_BUILD_JOBS', 'CARGO_INCREMENTAL', 'RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS', 'RUSTC_WRAPPER', 'RUST_MIN_STACK', 'VIZE_TEST_DISABLE_TSGO'].map((key) => [key, process.env[key] ?? null]));
  manifest.source_before = sourceWitness(); save();
  const build = await capture('build', [...binding.cargo_base_args, '--verbose', '--no-run']);
  image = harness(fs.readFileSync(build.stdout, 'utf8'), binding.cargo_features_exact);
  manifest.actual_rustc_invocation = rustcFeatures(fs.readFileSync(build.stderr, 'utf8'), binding.cargo_features_exact);
  assert(fs.realpathSync(image).startsWith(fs.realpathSync(process.env.CARGO_TARGET_DIR) + path.sep));
  manifest.image_before = imageReceipt(image); save();
  const listed = await capture('catalog', [...binding.cargo_base_args, '--', '--list', '--format', 'terse']);
  manifest.catalog = catalog(fs.readFileSync(listed.stdout, 'utf8'), binding);
  sameImage(manifest.image_before, imageReceipt(image)); save();
  const executed = await capture('tests', [...binding.cargo_base_args, '--', '--nocapture']);
  manifest.result = suite(fs.readFileSync(executed.stdout, 'utf8'), manifest.catalog); workComplete = true;
} catch (error) { manifest.errors.push(String(error)); }
finally {
  const attempt = (label, action) => { try { manifest[label] = action(); } catch (error) { manifest.errors.push(`${label}: ${error}`); } };
  attempt('source_final', sourceWitness);
  if (image) attempt('image_final', () => { const value = imageReceipt(image); sameImage(manifest.image_before, value); return value; });
  manifest.raw_final = [];
  for (const expected of reached.values()) attempt(`raw_${path.basename(expected.file)}`, () => {
    const value = receipt(expected.file);
    assert.equal(value.path, expected.path); assert.equal(value.dev, expected.dev); assert.equal(value.ino, expected.ino);
    assert.equal(value.bytes, expected.bytes); assert.equal(value.sha256, expected.sha256);
    assert(expected.sealed, 'unsealed raw file keeps attempt partial');
    manifest.raw_final.push(value); return value;
  });
  manifest.functional_complete = workComplete && manifest.errors.length === 0;
  manifest.qualified = false; save(); fs.fsyncSync(journalFd); fs.closeSync(journalFd);
}
process.exitCode = manifest.functional_complete ? 0 : 1;
