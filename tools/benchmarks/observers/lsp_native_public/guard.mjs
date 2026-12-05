import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const digest = (data) => createHash('sha256').update(data).digest('hex');
export function validateSource(rows, binding) {
  assert.equal(rows.length, binding.source_files.length);
  assert.equal(new Set(rows.map((row) => row.relative)).size, rows.length);
  for (const expected of binding.source_files) {
    const row = rows.find((value) => value.relative === expected.path);
    assert(row, expected.path); assert.equal(row.bytes, expected.bytes); assert.equal(row.sha256, expected.sha256);
  }
}
export function validateProvider(metadata, image, binding) {
  assert.equal(metadata.name, binding.native.name); assert.equal(metadata.version, binding.native.version);
  assert.equal(image.bytes, binding.native.bytes); assert.equal(image.sha256, binding.native.sha256);
}
export function validateCli(receipt, image, binding, version) {
  assert.equal(receipt.schema, 'vize.differential.build'); assert.equal(receipt.version, 1);
  assert.equal(receipt.recipe, 'cargo build --profile ci -p vize');
  assert.equal(receipt.sourceRevision, binding.source_merge); assert.equal(receipt.binaryPath, 'target/ci/vize');
  assert.equal(receipt.binarySha256, image.sha256); assert.equal(receipt.cliVersion, `vize ${version}-dev`);
}
export function sameProvider(before, after) {
  for (const key of ['path', 'bytes', 'sha256', 'dev', 'ino', 'mode', 'mtimeNs', 'ctimeNs']) assert.equal(after[key], before[key], key);
}
export function validateOracleEnvironment(environment) {
  for (const name of ['VIZE_GOLDEN_CAPTURE', 'VIZE_TEST_DISABLE_TSGO', 'GODEBUG', 'LD_PRELOAD', 'VALGRIND_OPTS', 'VIZE_LSP_CURRENT_BASELINE']) assert(!environment[name], `unexpected ${name}`);
}
function receipt(file) {
  const resolved = fs.realpathSync(file); const fd = fs.openSync(resolved, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const before = fs.fstatSync(fd, { bigint: true }); assert(before.isFile());
    const hash = createHash('sha256'); const buffer = Buffer.alloc(1024 * 1024); let bytes = 0;
    for (;;) { const count = fs.readSync(fd, buffer, 0, buffer.length, null); if (!count) break; hash.update(buffer.subarray(0, count)); bytes += count; }
    const after = fs.fstatSync(fd, { bigint: true });
    for (const key of ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs']) assert.equal(after[key], before[key]);
    assert.equal(BigInt(bytes), before.size);
    return { path: resolved, bytes, sha256: hash.digest('hex'), dev: String(before.dev), ino: String(before.ino), mode: String(before.mode), mtimeNs: String(before.mtimeNs), ctimeNs: String(before.ctimeNs) };
  } finally { fs.closeSync(fd); }
}
function metadata(command, args, source) {
  const result = spawnSync(command, args, { cwd: source, encoding: 'utf8' });
  assert.equal(result.status, 0, `${command}: ${result.stderr}`); return result.stdout.trim();
}
export function run(mode, source, output, binding) {
  assert(['before', 'after'].includes(mode)); fs.mkdirSync(output, { recursive: true });
  const result = { mode, qualified: false, functional_complete: false, errors: [], scope: 'Original28 native/public functional only; no OS-PID census, universal per-request Go, latency or performance claim' };
  const attempt = (key, action) => { try { result[key] = action(); } catch (error) { result.errors.push(`${key}: ${error}`); } };
  attempt('source', () => {
    assert.equal(metadata('git', ['rev-parse', 'HEAD'], source), binding.source_merge);
    assert.equal(metadata('git', ['rev-parse', 'HEAD^{tree}'], source), binding.source_tree);
    assert.equal(metadata('git', ['diff', '--name-only', 'HEAD'], source), '');
    const rows = binding.source_files.map((expected) => ({ relative: expected.path, ...receipt(path.join(source, expected.path)) })); validateSource(rows, binding); return rows;
  });
  attempt('provider', () => {
    const directory = path.join(source, 'node_modules', '@typescript', 'typescript-linux-x64');
    const packageFile = path.join(directory, 'package.json'); const image = receipt(path.join(directory, 'lib', 'tsc'));
    assert((BigInt(image.mode) & 0o111n) !== 0n); const packageMetadata = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
    validateProvider(packageMetadata, image, binding); return { image, package: receipt(packageFile), name: packageMetadata.name, version: packageMetadata.version };
  });
  if (mode === 'before') attempt('admission', () => {
    assert.equal(process.version, 'v24.14.0'); assert.equal(process.platform, 'linux'); assert.equal(process.arch, 'x64');
    validateOracleEnvironment(process.env);
    assert(result.provider, 'exact provider required');
    for (const name of ['CORSA_BIN', 'CORSA_PATH', 'CORSA_EXECUTABLE', 'TSGO_PATH', 'TSGO_EXECUTABLE', 'TSRS_PATH', 'TSRS_EXECUTABLE']) if (process.env[name]) assert.equal(fs.realpathSync(process.env[name]), result.provider.image.path, name);
    assert(!result.provider.image.path.includes('\n')); assert(process.env.GITHUB_ENV);
    fs.appendFileSync(process.env.GITHUB_ENV, `CORSA_PATH=${result.provider.image.path}\n`);
    return { native_path: result.provider.image.path, native_required_by_original_action: true, golden_update_mode: false, independent_process_census: false };
  });
  if (mode === 'after') {
    attempt('before', () => { const before = JSON.parse(fs.readFileSync(path.join(output, 'before.json'), 'utf8')); assert.equal(before.errors.length, 0); assert(before.provider); sameProvider(before.provider.image, result.provider.image); sameProvider(before.provider.package, result.provider.package); return before; });
    attempt('cli', () => {
      const file = path.join(source, 'target', 'ci', 'vize'); const image = receipt(file); assert((BigInt(image.mode) & 0o111n) !== 0n);
      const build = JSON.parse(fs.readFileSync(`${file}.differential-build.json`, 'utf8'));
      const cargo = fs.readFileSync(path.join(source, 'Cargo.toml'), 'utf8'); const version = cargo.match(/\[workspace\.package\][\s\S]*?^version = "([^"]+)"/mu)?.[1]; assert(version);
      validateCli(build, image, binding, version); return { image, build, launch_hash_probe_authority: 'Existing source-required LspSession validates this receipt, actual CLI hash and version probe before every source launch; no retained executable bytes' };
    });
    result.original_action_outcome = process.env.NATIVE_ACTION_OUTCOME ?? 'not-reached';
    result.functional_complete = result.errors.length === 0 && result.original_action_outcome === 'success';
  }
  const destination = path.join(output, `${mode}.json`); const fd = fs.openSync(destination, 'wx');
  try { fs.writeFileSync(fd, JSON.stringify(result, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  const directory = fs.openSync(output, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
  try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
  return result;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, source, output] = process.argv.slice(2); const binding = JSON.parse(fs.readFileSync(new URL('./bindings.json', import.meta.url), 'utf8'));
  const result = run(mode, source, output, binding); process.exitCode = result.errors.length || (mode === 'after' && !result.functional_complete) ? 1 : 0;
}
