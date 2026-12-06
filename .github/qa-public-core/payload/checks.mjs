import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { read, sha } from './io.mjs';

export function parseDiagnostics(stdout) {
  const lines = stdout.replace(/\r\n/g, '\n').split('\n');
  const diagnostics = [], unparsed = [];
  for (const line of lines) {
    if (!/\berror TS\d+:/i.test(line)) continue;
    const match = line.match(/^(.+)\((\d+),(\d+)\): error (TS\d+): (.*)$/);
    if (!match) { unparsed.push(line); continue; }
    diagnostics.push({ file: match[1], line1Based: Number(match[2]), column1BasedUtf16: Number(match[3]), code: match[4], message: match[5] });
  }
  return { diagnostics, unparsed };
}
export function processHealthy(row, status) {
  assert.equal(row.status, status); assert.equal(row.signal, null); assert.equal(row.error, null);
  assert.deepEqual(row.utf8Errors, { stdout: null, stderr: null }); assert.equal(row.stderr, '');
}
export function strictPacket(comparison, { files, errors, warnings = 0 }) {
  assert.equal(comparison.executionHealthy, true); assert.equal(comparison.packetFileInventoryMatches, true);
  assert.equal(comparison.signal, null); assert.equal(comparison.error, null); assert.equal(comparison.stderr, ''); assert.equal(comparison.parseError, null);
  assert.equal(comparison.expected.length, files); assert.equal(comparison.actual.length, files);
  assert.equal(comparison.expected.reduce((n, row) => n + row.errorCount, 0), errors);
  assert.equal(comparison.expected.reduce((n, row) => n + row.warningCount, 0), warnings);
  assert.equal(comparison.status, errors > 0 ? 1 : 0); assert.equal(comparison.expectedStatus, comparison.status);
  assert.deepEqual(comparison.actual, comparison.expected);
}
export function linter(output, id, fixtures) {
  const modes = {
    'linter-review-14435': [['default', 8, 8, 0]],
    'linter-props-14448': [['default', 35, 27, 0], ['shallow', 7, 5, 0], ['warning', 1, 0, 1], ['disabled', 1, 0, 0]],
    'linter-arrow-14462': [['default', 6, 5, 0], ['shallow', 6, 3, 0], ['warning', 1, 0, 2], ['disabled', 6, 0, 0]],
  };
  let expectations = modes[id];
  if (id === 'linter-cjs-14463') {
    const names = fs.readdirSync(path.join(fixtures, 'linter-cjs')).filter(n => n.endsWith('.txt')).sort().map(n => n.slice(0, -4));
    assert.equal(names.length, 26); expectations = names.map(name => [name, 1, null, 0]);
  }
  assert(expectations);
  const found = fs.readdirSync(output).filter(n => n.endsWith('.comparison.json')).sort();
  assert.deepEqual(found, expectations.map(([name]) => name + '.comparison.json').sort());
  let totalErrors = 0;
  for (const [name, files, errors, warnings] of expectations) {
    const row = read(path.join(output, name + '.comparison.json'));
    const expectedErrors = errors ?? row.expected.reduce((n, r) => n + r.errorCount, 0);
    if (id === 'linter-cjs-14463') assert([0, 1].includes(expectedErrors));
    strictPacket(row, { files, errors: expectedErrors, warnings }); totalErrors += expectedErrors;
  }
  if (id === 'linter-cjs-14463') assert.equal(totalErrors, 15);
  return { observations: expectations.length, completePacketEquality: true, expectedErrorsAcrossModes: totalErrors,
    modes: expectations.map(([name, files, errors, warnings]) => ({ name, files, errors, warnings })) };
}
export function compiler(output, nativeSha256, fixtures) {
  const { results } = read(path.join(output, 'compiler-raw.json'));
  assert.equal(results.length, 29); assert.equal(new Set(results.map(row => row.id)).size, 29);
  const expectedInputs = [];
  for (const name of ['Emits', 'Options', 'Slots', 'Expose']) for (const options of [{}, { ssr: true }, { vapor: true }, { isProd: true }]) expectedInputs.push({ group: 'singleton', name: `Duplicate${name}`, options: { filename: 'Layout.vue', ...options }, control: false });
  for (const name of ['DuplicateDefault', 'DuplicateExplicitDefault', 'DuplicateNamed']) for (const options of [{}, { isProd: true }, { ssr: true }, { vapor: true }]) expectedInputs.push({ group: 'model', name, options: { filename: 'Layout.vue', ...options }, control: false });
  expectedInputs.push({ group: 'model', name: 'Layout', options: { filename: 'Layout.vue', ssr: true }, control: true });
  assert.deepEqual(results.map(({ group, name, options, control }) => ({ group, name, options, control })), expectedInputs);
  const expectedModule = fs.readFileSync(path.join(fixtures, 'model/module.expected.txt'));
  assert.equal(sha(expectedModule), '52807a4c22adf3fa5cd3e4beaa1072786907d1b15ef4653dd1bc7bd4dd3d348d');
  for (const row of results) {
    processHealthy(row.process, 0); assert.equal(row.process.stdout, ''); assert.equal(row.packetError, null);
    const packet = row.packet; assert.equal(packet.id, row.id); assert.equal(packet.sourceSha256, row.sourceSha256); assert.deepEqual(packet.options, row.options); assert.equal(packet.error, null);
    assert.equal(packet.worker.node, 'v24.14.0'); assert.equal(packet.worker.platform, 'linux'); assert.equal(packet.worker.arch, 'x64');
    assert.equal(packet.loadedImages.length, 1); assert.equal(packet.loadedImages[0].sha256, nativeSha256);
    assert(packet.losslessV8 && packet.losslessV8.bytes > 0);
    assert.equal(sha(fs.readFileSync(path.join(output, packet.losslessV8.file))), packet.losslessV8.sha256);
    assert.deepEqual(packet.result.errors, row.expectedErrors); assert.deepEqual(packet.result.warnings, []);
    if (row.control) assert(Buffer.from(packet.result.code).equals(expectedModule)); else assert.equal(packet.result.code, '');
  }
  assert.equal(results.filter(r => r.group === 'singleton').length, 16);
  assert.equal(results.filter(r => r.group === 'model' && !r.control).length, 12);
  assert.equal(results.filter(r => r.control).length, 1);
  return { observations: 29, singleton: 16, model: 12, validSsrWholeModule: true, v8ObjectsPreserved: true };
}
function cssProcessHealthy(row, file, phase) {
  assert.equal(row.status, 0); assert.equal(row.signal, null); assert.equal(row.error, null);
  assert.deepEqual(row.utf8Errors, { stdout: null, stderr: null }); assert.equal(row.stdout, '');
  const progress = {
    firstWrite: `Found 1 file(s)\nReformatted: ${file}\n\nFormatted 1 file(s)\n  1 file(s) reformatted\n`,
    unchangedWrite: 'Found 1 file(s)\n\nFormatted 1 file(s)\n  1 file(s) unchanged\n',
    finalCheck: 'Found 1 file(s)\n\nChecked 1 file(s)\n  1 file(s) already formatted\n',
  };
  assert(Object.hasOwn(progress, phase)); assert.equal(row.stderr, progress[phase]);
}
export function css(output, sourcePins) {
  const { rows } = read(path.join(output, 'css-raw.json'));
  assert.deepEqual(rows.map(row => row.id), ['css-indent', 'css-declined']);
  for (const row of rows) {
    const expected = sourcePins.cssOracle.rows.find(r => r.id === row.id); assert(expected);
    assert.equal(row.error, null); assert.equal(row.input.bytes, expected.inputBytes); assert.equal(row.expected.bytes, expected.expectedBytes);
    assert.equal(row.inputMinified.error, null); assert.deepEqual(row.inputMinified.warnings, []); assert.equal(row.inputMinified.output, expected.minified);
    assert.deepEqual(row.expectedMinified, row.inputMinified);
    assert.deepEqual(row.passes.map(p => p.pass), [1, 2, 3]);
    const file = path.join(output, row.id, 'App.vue');
    for (const pass of row.passes) {
      cssProcessHealthy(pass, file, pass.pass === 1 ? 'firstWrite' : 'unchangedWrite'); assert.equal(pass.readError, null); assert.deepEqual(pass.output, row.expected);
      assert.deepEqual(pass.minified, row.inputMinified);
    }
    cssProcessHealthy(row.finalCheck, file, 'finalCheck'); assert.equal(row.finalCheck.readError, null); assert.deepEqual(row.finalCheck.output, row.expected); assert.deepEqual(row.finalCheck.minified, row.inputMinified);
  }
  return { observations: 2, exactBytesEveryPass: true, literalValuesPreserved: true, finalChecks: 2 };
}
export function requiredMapper(output, fixtures) {
  const { rows } = read(path.join(output, 'mapper-raw.json'));
  assert.deepEqual(rows.map(row => [row.noImplicitAny, row.control]), [[true, false], [true, true], [false, false], [false, true]]);
  const message = "Property 'index' is missing in type '{ item: number; }' but required in type '{ item: number; index: number; }'.";
  const expected = ['src/Missing.vue', 'src/Spread.vue'].map(file => ({ file, line1Based: 5, column1BasedUtf16: 12, code: 'TS2741', message }));
  const original = read(path.join(fixtures, 'mapper-required-props/tsconfig.json.txt'));
  for (const row of rows) {
    assert.deepEqual(row.config, { ...original, compilerOptions: { ...original.compilerOptions, noImplicitAny: row.noImplicitAny }, ...(row.control ? { include: ['src/Valid.vue'] } : {}) });
    processHealthy(row, row.control ? 0 : 2); const parsed = parseDiagnostics(row.stdout); assert.deepEqual(parsed.unparsed, []);
    assert.deepEqual(parsed.diagnostics, row.control ? [] : expected);
    if (row.control) assert.equal(row.stdout, '');
  }
  return { observations: 4, requiredPayloadDiagnostics: 2, validControlDiagnostics: 0 };
}
export function nameMapper(output, pins, fixtures) {
  const { rows } = read(path.join(output, 'mapper-name-raw.json'));
  assert.deepEqual(rows.map(row => ({ newline: row.newline, noImplicitAny: row.noImplicitAny })), pins.cm41.conditions);
  const expected = [...pins.cm41.expectedDiagnosticStarts].sort(tupleOrder);
  assert.equal(expected.length, 26);
  assert.equal(expected.filter(row => row.code === 'TS2339').length, 21); assert.equal(expected.filter(row => row.code === 'TS2322').length, 5);
  const original = read(path.join(fixtures, 'mapper-slot-name/tsconfig.json.txt'));
  const stored = pins.files.filter(row => row.path.startsWith('fixtures/mapper-slot-name/src/')).map(row => row.path);
  for (const row of rows) {
    processHealthy(row, 2); assert.equal(row.inputs.length, 36);
    assert.deepEqual(row.config, { ...original, compilerOptions: { ...original.compilerOptions, noImplicitAny: row.noImplicitAny } });
    const expectedInputs = stored.map(file => {
      const data = fs.readFileSync(path.join(fixtures, '..', file)).toString('utf8').replace(/\r\n/g, '\n').replaceAll('\n', row.newline === 'CRLF' ? '\r\n' : '\n');
      return { file: file.slice('fixtures/mapper-slot-name/'.length, -4), bytes: Buffer.byteLength(data), sha256: sha(data) };
    }).sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
    assert.deepEqual(row.inputs, expectedInputs);
    const parsed = parseDiagnostics(row.stdout); assert.deepEqual(parsed.unparsed, []);
    const actual = parsed.diagnostics.map(({ message, ...tuple }) => tuple).sort(tupleOrder);
    assert.deepEqual(actual, expected);
  }
  return { observations: 4, inputsPerCondition: 36, diagnosticTuplesPerCondition: 26, fullMessagesAndEndSpansAsserted: false };
}
function tupleOrder(a, b) { return (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || a.line1Based - b.line1Based || a.column1BasedUtf16 - b.column1BasedUtf16 || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0); }
