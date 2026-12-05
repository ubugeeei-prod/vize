import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {serialize} from 'node:v8';
import {fileURLToPath} from 'node:url';

export const payload = path.dirname(fileURLToPath(import.meta.url));
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function verifyPayload() {
  const frozen = JSON.parse(fs.readFileSync(path.join(payload, 'freeze.json'), 'utf8'));
  for (const [file, expected] of Object.entries(frozen.files))
    assert.equal(hash(fs.readFileSync(path.join(payload, file))), expected, `payload changed: ${file}`);
  return frozen;
}
export function context(rootArgument, version, directory) {
  assert(rootArgument && version && directory, 'exact FRESH_ROOT and VERSION are required');
  assert.equal(process.version, 'v24.14.0', 'use the frozen Node runtime');
  assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  assert(!process.env.NODE_PATH && !process.env.NODE_OPTIONS, 'unset external Node loaders/paths');
  const root = fs.realpathSync(rootArgument);
  const require = createRequire(path.join(root, 'package.json'));
  const prepared = JSON.parse(fs.readFileSync(path.join(payload, 'prepared.json'), 'utf8'));
  const write = (name, bytes) => {
    const destination = path.join(directory, name);
    fs.mkdirSync(path.dirname(destination), {recursive: true});
    fs.writeFileSync(destination, bytes);
    return destination;
  };
  const json = (name, value) => write(name + '.json', JSON.stringify(value, null, 2) + '\n');
  const raw = (name, value) => {
    write(name + '.v8', serialize(value));
    json(name, value); // Display only; the V8 file retains undefined properties and raw Errors.
  };
  const inside = file => {
    const resolved = fs.realpathSync(file);
    assert(resolved.startsWith(root + path.sep), `outside fresh consumer: ${resolved}`);
    return resolved;
  };
  const packages = {};
  const freshManifest = fs.readFileSync(path.join(root, 'package.json'));
  write('packages/fresh-root.package.json', freshManifest);
  for (const [name, expected] of Object.entries(prepared.requiredPackages)) {
    const manifestPath = inside(path.join(root, 'node_modules', name, 'package.json'));
    const bytes = fs.readFileSync(manifestPath);
    const manifest = JSON.parse(bytes);
    write('packages/' + name.replaceAll('/', '__') + '.json', bytes);
    packages[name] = {manifest, manifestPath, root: path.dirname(manifestPath), sha256: hash(bytes)};
    json('package-preconditions', packages);
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, expected === 'EXACT_VERSION_ARGUMENT' ? version : expected, name);
  }
  const entry = inside(require.resolve('@vizejs/native'));
  const cliPackage = packages.vize;
  const cliRequire = createRequire(cliPackage.manifestPath);
  assert.equal(inside(cliRequire.resolve('@vizejs/native')), entry, 'CLI and native must share the exact binding');
  const cli = inside(path.join(cliPackage.root, cliPackage.manifest.bin.vize));
  const schema = inside(require.resolve('vize/pkl/vize.pkl'));
  const schemaDirectory = path.dirname(schema);
  const schemaFiles = {};
  function retainSchemas(folder) {
    for (const entry of fs.readdirSync(folder, {withFileTypes: true})) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) retainSchemas(file);
      else if (entry.isFile() && entry.name.endsWith('.pkl')) {
        inside(file);
        const relative = path.relative(schemaDirectory, file);
        const bytes = fs.readFileSync(file);
        schemaFiles[relative] = {bytes: bytes.length, sha256: hash(bytes)};
        write('packages/pkl-schema/' + relative, bytes);
      }
    }
  }
  retainSchemas(schemaDirectory);
  const env = {...process.env, PATH: path.join(root, 'node_modules/.bin') + path.delimiter + process.env.PATH};
  const command = (name, executable, args, cwd = directory, expectedStatus = 0) => {
    const started = new Date().toISOString();
    const result = spawnSync(executable, args, {cwd, env, timeout: 60_000, maxBuffer: 16 << 20});
    write('commands/' + name + '.stdout.bin', result.stdout ?? Buffer.alloc(0));
    write('commands/' + name + '.stderr.bin', result.stderr ?? Buffer.alloc(0));
    raw('commands/' + name + '.process', {
      executable, args, cwd, started, finished: new Date().toISOString(), status: result.status,
      signal: result.signal, error: result.error, PATH: env.PATH, JAVA_HOME: env.JAVA_HOME,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null, name);
    assert.equal(result.status, expectedStatus, `${name}: raw streams retained in commands/`);
    return result;
  };
  const native = require('@vizejs/native');
  const binaries = Object.keys(require.cache).filter(file => file.endsWith('.node')).map(file => {
    inside(file);
    const bytes = fs.readFileSync(file);
    return {path: file, bytes: bytes.length, sha256: hash(bytes)};
  });
  assert(binaries.length > 0, 'retain the actually loaded public native binding identity');
  json('package-receipt', {
    rootArgument, root, version, node: process.version, platform: process.platform, arch: process.arch,
    freshManifestSHA256: hash(freshManifest),
    packages, nativeEntry: {path: entry, sha256: hash(fs.readFileSync(entry))}, nativeBinaries: binaries,
    cli: {path: cli, sha256: hash(fs.readFileSync(cli))}, schema, schemaFiles,
    packageLock: ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].filter(file => fs.existsSync(path.join(root, file)))
      .map(file => ({file, sha256: hash(fs.readFileSync(path.join(root, file)))})),
  });
  const stock = JSON.parse(fs.readFileSync(path.join(payload, 'fixtures/modes.vue3.5.35.json.txt'), 'utf8'));
  assert.equal(stock.fixtures.length, 44);
  for (const row of stock.fixtures) assert.equal(hash(row.source), row.sourceSHA256);
  return {root, version, directory, require, native, cli, schema, packages, stock, write, json, raw, inside, command};
}

export function publicCall(ctx, name, invoke) {
  try {
    const result = invoke();
    ctx.raw(name, result);
    return result;
  } catch (error) {
    ctx.raw(name + '.thrown', error);
    throw error;
  }
}
