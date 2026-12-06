import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {serialize} from 'node:v8';
import {sameRefusal, validateErrorDetails} from '../payloads/props/native.mjs';

const read = name => JSON.parse(fs.readFileSync(new URL(`fixtures/props44-requested-hashes/${name}.json`, import.meta.url)));
const input = read('0-input');
const single = read('2-single');
const batch = read('1-results').results[0];
const target = read('4-targets').targets[1].results[0];
const source = input.source;
const start = source.indexOf('{ count }');
assert(start >= 0);
const point = offset => ({
  line: source.slice(0, offset).split('\n').length,
  column: offset - source.lastIndexOf('\n', offset - 1) - 1,
});
const from = point(start), to = point(start + '{ count }'.length);
// Source-derived 853 DTO controls, never represented as observed public output.
const detail = {
  message: single.errors[0], code: 'PROPS_DESTRUCTURE_PROHIBITED',
  line: from.line, column: from.column, endLine: to.line, endColumn: to.column,
};
const rich = (row, details = [structuredClone(detail)]) => ({...row, errorDetails: details});

test('optional metadata retains old raw records and requires details for latest props44 source refusals', () => {
  const retained = serialize({input, single, batch, target});
  sameRefusal(batch, single, true);
  validateErrorDetails(single);
  assert.throws(() => validateErrorDetails(single, source));
  validateErrorDetails(rich(single), source);
  validateErrorDetails({...single, errors: []}, source);
  assert.throws(() => validateErrorDetails({...single, errors: [], errorDetails: []}, source));
  assert.throws(() => validateErrorDetails({...single, errorDetails: null}, source));
  validateErrorDetails({errors: ['unlocated source error'], errorDetails: [{message: 'unlocated source error'}]});
  assert.deepEqual(serialize({input, single, batch, target}), retained);
});

test('the entire errorDetails vector compares across single, result and target records', () => {
  for (const row of [batch, target]) {
    sameRefusal(rich(row), rich(single), true);
    for (const key of ['message', 'code', 'line', 'column', 'endLine', 'endColumn']) {
      const changed = {...detail, [key]: typeof detail[key] === 'number' ? detail[key] + 1 : 'changed'};
      assert.throws(() => sameRefusal(rich(row, [changed]), rich(single), true), key);
    }
    assert.throws(() => sameRefusal(row, rich(single), true));
    assert.throws(() => sameRefusal(rich(row, [detail, detail]), rich(single), true));
    assert.throws(() => sameRefusal(rich(row, []), rich(single), true));
  }
});

test('detail messages, declared own fields, source coordinates and field types stay strict', () => {
  for (const changed of [
    {...detail, message: 'changed'}, {...detail, code: 'changed'}, {...detail, code: undefined},
    {...detail, line: 0}, {...detail, line: '2'}, {...detail, line: 1.5},
    {...detail, column: -1}, {...detail, column: 0x100000000},
    {...detail, endLine: 0}, {...detail, endColumn: Infinity},
    {...detail, line: undefined}, {...detail, column: undefined},
    {...detail, endLine: undefined}, {...detail, endColumn: undefined},
    {...detail, line: 999}, {...detail, column: 999},
    {...detail, endLine: detail.line, endColumn: detail.column - 1},
    {...detail, unexpected: true}, {...detail, [Symbol('unowned')]: 1},
  ]) assert.throws(() => validateErrorDetails(rich(single, [changed]), source));
  const unowned = Object.create({message: detail.message});
  Object.assign(unowned, detail);
  delete unowned.message;
  assert.throws(() => validateErrorDetails(rich(single, [unowned]), source));
  assert.throws(() => validateErrorDetails(rich(single, ['wrong type']), source));
  assert.throws(() => validateErrorDetails(rich(single, [{}]), source));
});

test('source-aware UTF-16 positions admit real character boundaries and reject split surrogate pairs', () => {
  const message = 'Unicode source error';
  const row = {errors: [message], errorDetails: [{message, line: 1, column: 1, endLine: 1, endColumn: 3}]};
  validateErrorDetails(row, 'é🙂count');
  assert.throws(() => validateErrorDetails({...row, errorDetails: [{...row.errorDetails[0], column: 2}]}, 'é🙂count'));
  assert.throws(() => validateErrorDetails({...row, errorDetails: [{...row.errorDetails[0], endColumn: 2}]}, 'é🙂count'));
});
