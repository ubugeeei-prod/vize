import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {serialize} from 'node:v8';
import {payload, publicCall} from './common.mjs';
import {observe} from './runtime.mjs';

const stableFacets = [
  'code', 'map', 'css', 'errors', 'errorDetails', 'warnings', 'templateHash', 'scriptHash', 'styleHash',
  'hasScoped', 'styles', 'customBlocks', 'macroArtifacts', 'moduleShape',
];
const refusalFacets = [
  'code', 'map', 'css', 'errors', 'errorDetails', 'warnings', 'hasScoped', 'styles',
  'customBlocks', 'macroArtifacts', 'moduleShape',
];
const keys = new Set([...stableFacets, 'typeProject', 'dependencies', 'path', 'scopeId']);
const detailKeys = new Set(['message', 'code', 'line', 'column', 'endLine', 'endColumn']);
const refusalCodes = new Map([
  ['Props destructure is explicitly prohibited via config.', 'PROPS_DESTRUCTURE_PROHIBITED'],
  ["withDefaults' first argument must be a defineProps call.", 'WITH_DEFAULTS_DEFINE_PROPS'],
]);

/** The original props44 errors are direct script errors, not rendered template lists. */
export function validateErrorDetails(row, source) {
  if (source !== undefined) assert.equal(typeof source, 'string');
  if (row.errors.length === 0) {
    assert.equal(row.errorDetails, undefined, 'errorDetails must be absent without errors');
    return;
  }
  if (row.errorDetails === undefined) {
    // The DTO is optional (including older public records). The latest-source
    // props44 matrix supplies source and requires its located refusal details.
    assert.equal(source, undefined, 'props44 source refusals must retain errorDetails');
    return;
  }
  assert(Object.hasOwn(row, 'errorDetails'));
  assert(Array.isArray(row.errorDetails));
  assert.equal(row.errorDetails.length, row.errors.length);
  const lines = source === undefined ? undefined : source.split('\n');
  for (const [index, detail] of row.errorDetails.entries()) {
    assert(detail && typeof detail === 'object' && !Array.isArray(detail));
    for (const key of Reflect.ownKeys(detail)) assert(detailKeys.has(key), `unreviewed error detail key: ${String(key)}`);
    assert(Object.hasOwn(detail, 'message'));
    assert.equal(typeof detail.message, 'string');
    assert.equal(detail.message, row.errors[index]);
    if (detail.code !== undefined) {
      assert(Object.hasOwn(detail, 'code'));
      assert.equal(typeof detail.code, 'string');
    }
    const code = refusalCodes.get(detail.message);
    if (code !== undefined) assert.equal(detail.code, code);
    for (const [lineKey, columnKey] of [['line', 'column'], ['endLine', 'endColumn']]) {
      const line = detail[lineKey], column = detail[columnKey];
      assert.equal(line === undefined, column === undefined, 'coordinate pairs must stay together');
      if (line === undefined) {
        if (source !== undefined && code !== undefined) assert.fail('known props44 refusal lost its source position');
        continue;
      }
      assert(Object.hasOwn(detail, lineKey) && Object.hasOwn(detail, columnKey));
      assert(Number.isInteger(line) && line >= 1 && line <= 0xffffffff, lineKey);
      assert(Number.isInteger(column) && column >= 0 && column <= 0xffffffff, columnKey);
      if (lines) {
        assert(line <= lines.length, lineKey);
        const text = lines[line - 1];
        assert(column <= text.length, columnKey);
        const previous = text.charCodeAt(column - 1), current = text.charCodeAt(column);
        assert(!(previous >= 0xd800 && previous <= 0xdbff && current >= 0xdc00 && current <= 0xdfff), 'UTF-16 position splits a source character');
      }
    }
    if (detail.line !== undefined && detail.endLine !== undefined)
      assert(detail.endLine > detail.line || detail.endLine === detail.line && detail.endColumn >= detail.column, 'source span is reversed');
  }
}

function schema(row, source) {
  for (const key of Reflect.ownKeys(row)) assert(keys.has(key), `unreviewed native result key: ${String(key)}`);
  assert.equal(typeof row.code, 'string');
  assert(Array.isArray(row.errors) && Array.isArray(row.warnings));
  assert.equal(typeof row.hasScoped, 'boolean');
  for (const key of ['styles', 'customBlocks', 'macroArtifacts']) assert(Array.isArray(row[key]), key);
  validateErrorDetails(row, source);
}
function sameFacets(actual, expected) {
  schema(actual); schema(expected);
  for (const facet of stableFacets) assert.deepEqual(actual[facet], expected[facet], facet);
}
export function sameRefusal(actual, expected, includeHashes = false) {
  schema(actual); schema(expected);
  assert.equal(typeof includeHashes, 'boolean');
  for (const facet of refusalFacets) assert.deepEqual(actual[facet], expected[facet], facet);
  // These parsed-source refusals retain requested descriptor hashes in batch
  // and target results. Only an omitted/false includeHashes suppresses them.
  // Pre-descriptor parse failures are a different contract. Never edit a result.
  assert.equal(typeof expected.templateHash, 'string');
  assert(expected.templateHash.length > 0);
  assert.equal(typeof expected.scriptHash, 'string');
  assert(expected.scriptHash.length > 0);
  assert.equal(expected.styleHash, undefined); // All 44 original inputs have no styles.
  for (const facet of ['templateHash', 'scriptHash', 'styleHash'])
    assert.equal(actual[facet], includeHashes ? expected[facet] : undefined, facet);
  for (const result of [actual, expected]) {
    assert.equal(result.typeProject, undefined);
    assert.equal(result.dependencies, undefined);
  }
}
function rejection(row) {
  if (row.compile.errors.length === 0) return null;
  if (row.id === 'withDefaults-asserted-inner-call')
    return "withDefaults' first argument must be a defineProps call.";
  assert(row.id.startsWith('defineProps-') && row.mode === 'error');
  return 'Props destructure is explicitly prohibited via config.';
}
export async function nativeMatrix(ctx) {
  const {native} = ctx;
  for (const name of ['compileSfc', 'compileSfcBatch', 'compileSfcBatchWithResults', 'compileSfcBatchForTargets'])
    assert.equal(typeof native[name], 'function', name);
  const observations = [];
  for (const [index, row] of ctx.stock.fixtures.entries()) {
    const label = `native/${index}`;
    const file = ctx.write(`inputs/matrix/${index}/${row.filename}`, row.source);
    const mode = row.mode === 'default' ? {} : {propsDestructure: row.mode};
    const singleOptions = {filename: row.filename, isTs: false, isProd: false, ssr: false, inlineTemplate: true, ...mode};
    const batchOptions = {
      isTs: false, isProd: false, ssr: false, inlineTemplate: true, threads: 1, ...mode,
      includeStyles: true, includeCustomBlocks: true, includeMacroArtifacts: true, includeHashes: true,
    };
    const files = [{path: file, source: row.source}];
    ctx.json(label + '/input', {stockIndex: index, id: row.id, source: row.source, sourceSHA256: row.sourceSHA256, singleOptions, batchOptions, files});
    const single = publicCall(ctx, label + '/single', () => native.compileSfc(row.source, singleOptions));
    const ssr = publicCall(ctx, label + '/ssr-single', () => native.compileSfc(row.source, {...singleOptions, ssr: true, inlineTemplate: false}));
    const results = publicCall(ctx, label + '/results', () => native.compileSfcBatchWithResults(files, batchOptions));
    const targets = publicCall(ctx, label + '/targets', () => native.compileSfcBatchForTargets(files, batchOptions, [
      {ssr: false, inlineTemplate: true}, {ssr: true, inlineTemplate: false},
    ]));
    const stats = publicCall(ctx, label + '/stats', () => native.compileSfcBatch(file, batchOptions));
    assert.equal(results.results.length, 1);
    assert.equal(results.results[0].path, file);
    assert.equal(targets.targets.length, 2);
    for (const target of targets.targets) assert.equal(target.results.length, 1);
    assert.equal(targets.dependenciesShared.length, 1);
    assert.equal(typeof targets.dependenciesShared[0], 'boolean');
    const message = rejection(row);
    for (const value of [single, ssr, results.results[0], ...targets.targets.map(target => target.results[0])]) {
      schema(value, row.source);
      assert.deepEqual(value.errors, message ? [message] : []);
    }
    if (message) {
      const repeated = publicCall(ctx, label + '/single-repeat', () => native.compileSfc(row.source, singleOptions));
      const repeatedSsr = publicCall(ctx, label + '/ssr-single-repeat', () => native.compileSfc(row.source, {...singleOptions, ssr: true, inlineTemplate: false}));
      assert.deepEqual(repeated, single);
      assert.deepEqual(serialize(repeated), serialize(single));
      assert.deepEqual(repeatedSsr, ssr);
      assert.deepEqual(serialize(repeatedSsr), serialize(ssr));
      sameRefusal(results.results[0], single, batchOptions.includeHashes);
      sameRefusal(targets.targets[0].results[0], single, batchOptions.includeHashes);
      sameRefusal(targets.targets[1].results[0], ssr, batchOptions.includeHashes);
    } else {
      sameFacets(results.results[0], single);
      sameFacets(targets.targets[0].results[0], single);
      sameFacets(targets.targets[1].results[0], ssr);
    }
    assert.equal(results.successCount, message ? 0 : 1);
    assert.equal(results.failedCount, message ? 1 : 0);
    for (const target of targets.targets) {
      assert.equal(target.successCount, message ? 0 : 1);
      assert.equal(target.failedCount, message ? 1 : 0);
      assert(Number.isFinite(target.timeMs) && target.timeMs >= 0);
    }
    assert.equal(stats.success, message ? 0 : 1);
    assert.equal(stats.failed, message ? 1 : 0);
    assert.equal(stats.inputBytes, Buffer.byteLength(row.source));
    assert.equal(stats.outputBytes, message ? 0 : Buffer.byteLength(single.code));
    for (const result of [results, targets, stats]) assert(Number.isFinite(result.timeMs) && result.timeMs >= 0);
    if (!message) {
      for (const [route, value] of [
        ['single', single], ['ssr-single', ssr], ['results', results.results[0]],
        ['target-dom', targets.targets[0].results[0]], ['target-ssr', targets.targets[1].results[0]],
      ]) assert.deepEqual(await observe(ctx, `${index}-${route}`, value.code, row.runtime.propInputs), row.runtime.html, `${row.id}/${row.mode}/${route}`);
    }
    observations.push({index, id: row.id, mode: row.mode, accepted: !message});
  }
  ctx.json('native/matrix-summary', observations);
}

export function configuredFalse(ctx) {
  const source = fs.readFileSync(path.join(payload, 'fixtures/Layout.vue.txt'), 'utf8');
  const expected = fs.readFileSync(path.join(payload, 'fixtures/module.expected.txt'), 'utf8');
  assert.equal(Buffer.byteLength(expected), 602);
  const options = {filename: 'Layout.vue', propsDestructure: false, ssr: true, inlineTemplate: false, isTs: false, isProd: false};
  const result = publicCall(ctx, 'native/configured-false', () => ctx.native.compileSfc(source, options));
  schema(result);
  assert.equal(result.code, expected);
  assert.equal(result.css, undefined);
  assert.equal(result.map, undefined);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.macroArtifacts, []);
  assert.deepEqual(result.styles, []);
  assert.deepEqual(result.customBlocks, []);
  assert.equal(result.hasScoped, false);
  ctx.json('native/configured-false-input', {source, options});
  const file = ctx.write('inputs/configured/Layout.vue', source);
  const batchOptions = {propsDestructure: false, ssr: true, inlineTemplate: false, isTs: false, isProd: false,
    threads: 1, includeHashes: true, includeStyles: true, includeCustomBlocks: true, includeMacroArtifacts: true};
  const files = [{path: file, source}];
  const results = publicCall(ctx, 'native/configured-false-results', () => ctx.native.compileSfcBatchWithResults(files, batchOptions));
  const targets = publicCall(ctx, 'native/configured-false-targets', () => ctx.native.compileSfcBatchForTargets(files, batchOptions, [{ssr: true, inlineTemplate: false}]));
  const stats = publicCall(ctx, 'native/configured-false-stats', () => ctx.native.compileSfcBatch(file, batchOptions));
  assert.equal(results.results.length, 1);
  assert.equal(targets.targets.length, 1);
  assert.equal(targets.targets[0].results.length, 1);
  sameFacets(results.results[0], result);
  sameFacets(targets.targets[0].results[0], result);
  assert.equal(stats.success, 1);
  assert.equal(stats.failed, 0);
  assert.equal(stats.inputBytes, Buffer.byteLength(source));
  assert.equal(stats.outputBytes, 602);
  return {source, expected, result};
}
