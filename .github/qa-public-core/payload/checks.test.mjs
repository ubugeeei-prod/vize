import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseDiagnostics, strictPacket, processHealthy, nameMapper } from './checks.mjs';
import { cleanEnv, read, sha } from './io.mjs';
import { betaSdk, validateBetaCommandTopology } from './auth.mjs';

function betaTopology() {
  const root = '/metadata-only', base = root + '/node_modules/';
  const sdk = { path: base + betaSdk.name + '/lib/tsc', realpath: base + betaSdk.name + '/lib/tsc', bytes: betaSdk.bytes, sha256: betaSdk.sha256, mode: 0o755 };
  const command = { path: base + '.bin/tsc', realpath: base + 'typescript/bin/tsc', bytes: 44, sha256: '1'.repeat(64), mode: 0o755 };
  const dispatcher = { path: base + 'typescript/lib/tsc.js', realpath: base + 'typescript/lib/tsc.js', bytes: 609, sha256: '2'.repeat(64), mode: 0o644 };
  const member = (relative, installed) => ({ member: 'package/' + relative, installed: structuredClone(installed) });
  return { root, sdk, command, dispatcher, typescriptManifest: { name: 'typescript', version: betaSdk.version, bin: { tsc: './bin/tsc' } },
    packages: { typescript: { version: betaSdk.version, installedMembers: [member('bin/tsc', command), member('lib/tsc.js', dispatcher)] },
      [betaSdk.name]: { version: betaSdk.version, installedMembers: [member('lib/tsc', sdk)] } },
    moduleResolution: { request: betaSdk.name + '/lib/tsc', from: dispatcher.realpath, supported: true, resolved: sdk.realpath, errorCode: null } };
}
test('actual tar and normalized registry command declarations select only the owned bin/tsc member', () => {
  // Public run47550623834: tar manifest SHA29955061... uses ./bin/tsc; registry SHAaa34e427... uses bin/tsc.
  for (const declaration of ['./bin/tsc', 'bin/tsc']) {
    const p = betaTopology(); p.typescriptManifest.bin.tsc = declaration;
    assert.equal(validateBetaCommandTopology(p).command.realpath, p.root + '/node_modules/typescript/bin/tsc');
    assert.equal(p.typescriptManifest.bin.tsc, declaration, 'Keep the original authenticated declaration intact');
  }
  for (const declaration of ['/bin/tsc', '../typescript/bin/tsc', './bin/../bin/tsc', '././bin/tsc', 'bin\\tsc', './lib/tsc.js', 'lib/tsc', './bin/tsc-other', '', null]) {
    const p = betaTopology(); p.typescriptManifest.bin.tsc = declaration; assert.throws(() => validateBetaCommandTopology(p));
  }
});
test('child binds the distinct public JS launcher and dispatcher to exact external authenticated package members', () => {
  const p = betaTopology(); validateBetaCommandTopology(p); assert.notEqual(p.command.realpath, p.sdk.realpath);
  for (const mutate of [q => q.command.realpath = q.sdk.realpath, q => q.command.sha256 = '3'.repeat(64), q => q.command.bytes++, q => q.command.realpath = '/foreign/tsc', q => q.typescriptManifest.bin.tsc = 'lib/tsc',
    q => q.dispatcher.sha256 = '3'.repeat(64), q => q.dispatcher.realpath = '/foreign/tsc.js', q => q.packages.typescript.installedMembers[0].installed.sha256 = '3'.repeat(64), q => q.packages.typescript.installedMembers.pop(),
    q => q.sdk.sha256 = '4'.repeat(64), q => q.sdk.bytes--, q => q.moduleResolution.resolved = '/foreign/tsc']) {
    const changed = structuredClone(p); mutate(changed); assert.throws(() => validateBetaCommandTopology(changed));
  }
});

test('diagnostic parser preserves UTF16 columns and messages but exposes unlocated extra errors', () => {
  const parsed = parseDiagnostics("src/日本語.vue(4,23): error TS2339: Property 'nope' does not exist.\r\n  Type detail remains raw.\r\nerror TS5000: Unlocated error\r\n");
  assert.deepEqual(parsed.diagnostics, [{ file: 'src/日本語.vue', line1Based: 4, column1BasedUtf16: 23, code: 'TS2339', message: "Property 'nope' does not exist." }]);
  assert.deepEqual(parsed.unparsed, ['error TS5000: Unlocated error']);
  assert.deepEqual(parseDiagnostics('Error TS5000: Unexpected casing\n').unparsed, ['Error TS5000: Unexpected casing']);
});
test('whole linter packet equality rejects equal-count message/span/schema changes and arbitrary exits', () => {
  const expected = [{ file: '/ordinary/Project.vue', messages: [{ line: 4, column: 23, message: 'Expected return', severity: 2 }], errorCount: 1, warningCount: 0 }];
  const packet = { executionHealthy: true, packetFileInventoryMatches: true, signal: null, error: null, stderr: '', parseError: null, actual: structuredClone(expected), expected, status: 1, expectedStatus: 1 };
  strictPacket(packet, { files: 1, errors: 1 });
  for (const mutate of [p => p.actual[0].messages[0].message += ' changed', p => p.actual[0].messages[0].column++, p => p.actual[0].extra = true, p => p.actual = [], p => p.status = 2, p => p.stderr = 'unexpected']) {
    const changed = structuredClone(packet); mutate(changed); assert.throws(() => strictPacket(changed, { files: 1, errors: 1 }));
  }
});
test('expected diagnostic exit2 still requires normal complete execution and empty stderr', () => {
  const row = { status: 2, signal: null, error: null, stderr: '', utf8Errors: { stdout: null, stderr: null } };
  processHealthy(row, 2);
  for (const changed of [{ ...row, signal: 'SIGTERM' }, { ...row, error: 'spawn failed' }, { ...row, status: 1 }, { ...row, stderr: 'warning' }, { ...row, utf8Errors: { stdout: 'invalid UTF8', stderr: null } }]) assert.throws(() => processHealthy(changed, 2));
});
test('caller credentials and ambient provider overrides are absent from product children', () => {
  const env = cleanEnv({ GH_TOKEN: 'unit-only', GITHUB_TOKEN: 'unit-only', NPM_TOKEN: 'unit-only', NODE_AUTH_TOKEN: 'unit-only', CORSA_PATH: '/other', TSGO_PATH: '/other', TSRS_PATH: '/other', VIZE_NATIVE_PATH: '/other', CORE_PUBLIC_AUTH_RECEIPT: '/auth', CORE_PUBLIC_AUTH_RECEIPT_SHA256: 'unit-only', PATH: '/node/bin' });
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'NPM_TOKEN', 'NODE_AUTH_TOKEN', 'CORSA_PATH', 'TSGO_PATH', 'TSRS_PATH', 'VIZE_NATIVE_PATH', 'CORE_PUBLIC_AUTH_RECEIPT', 'CORE_PUBLIC_AUTH_RECEIPT_SHA256']) assert.equal(env[name], undefined);
  assert.equal(env.PATH, '/node/bin');
});
test('CM41 accepts only all four source-pinned projects and exact26 tuples; message text is intentionally unpinned', () => {
  const scripts = path.dirname(fileURLToPath(import.meta.url)), pins = read(path.join(scripts, 'source-pins.json')), fixtures = path.join(scripts, 'fixtures');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vize-core-metadata-controls-'));
  try {
    const stored = pins.files.filter(row => row.path.startsWith('fixtures/mapper-slot-name/src/'));
    const original = read(path.join(fixtures, 'mapper-slot-name/tsconfig.json.txt'));
    const rows = pins.cm41.conditions.map(({ newline, noImplicitAny }) => ({ newline, noImplicitAny,
      config: { ...original, compilerOptions: { ...original.compilerOptions, noImplicitAny } },
      inputs: stored.map(row => {
        const data = fs.readFileSync(path.join(scripts, row.path)).toString('utf8').replace(/\r\n/g, '\n').replaceAll('\n', newline === 'CRLF' ? '\r\n' : '\n');
        return { file: row.path.slice('fixtures/mapper-slot-name/'.length, -4), bytes: Buffer.byteLength(data), sha256: sha(data) };
      }).sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0),
      status: 2, signal: null, error: null, stderr: '', utf8Errors: { stdout: null, stderr: null },
      stdout: pins.cm41.expectedDiagnosticStarts.map(row => `${row.file}(${row.line1Based},${row.column1BasedUtf16}): error ${row.code}: Message is not pinned by this source regression.`).join('\n') + '\n' }));
    const write = value => fs.writeFileSync(path.join(root, 'mapper-name-raw.json'), JSON.stringify({ rows: value }));
    write(rows); assert.equal(nameMapper(root, pins, fixtures).diagnosticTuplesPerCondition, 26);
    for (const mutate of [r => r.pop(), r => r[0].stdout = r[0].stdout.replace('TS2339', 'TS7053'), r => r[0].stdout += 'error TS5000: Extra\n', r => r[0].inputs.pop(), r => r[2].inputs[0].sha256 = '0'.repeat(64), r => r[1].config.compilerOptions.noImplicitAny = true]) {
      const changed = structuredClone(rows); mutate(changed); write(changed); assert.throws(() => nameMapper(root, pins, fixtures));
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
