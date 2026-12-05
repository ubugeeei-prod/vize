import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { captureSpawn } from './capture-child.mjs';

const [root, output] = process.argv.slice(2);
const require = createRequire(path.join(root, 'package.json'));
const lightningcss = require('lightningcss');
const cli = path.join(root, 'node_modules/.bin/vize');
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const hash = data => createHash('sha256').update(data).digest('hex');
function bytes(data) { return { utf8: data.toString('utf8'), bytes: data.length, sha256: hash(data) }; }
function minify(data) {
  try {
    const match = data.toString('utf8').match(/^<style>\n([\s\S]*)<\/style>\n$/);
    assert(match, 'Complete style SFC');
    const result = lightningcss.transform({ filename: 'App.css', code: Buffer.from(match[1]), minify: true });
    return { output: result.code.toString('utf8'), warnings: result.warnings, error: null };
  } catch (error) { return { error: error.message, output: null, warnings: null }; }
}
const rows = [];
fs.mkdirSync(output, { recursive: true });
for (const [id, flags] of [['css-indent', ['--vue-indent-script-and-style=true']], ['css-declined', []]]) {
  const directory = path.join(output, id); fs.mkdirSync(directory);
  const source = fs.readFileSync(path.join(fixtures, id, 'App.vue.txt'));
  const expected = fs.readFileSync(path.join(fixtures, id, 'reference.expected.txt'));
  const file = path.join(directory, 'App.vue'); fs.writeFileSync(file, source);
  const row = { id, mode: 'raw-observation-only', acceptance: null, input: bytes(source), expected: bytes(expected), inputMinified: minify(source), expectedMinified: minify(expected), passes: [] };
  for (let pass = 1; pass <= 3; pass++) {
    const result = captureSpawn(cli, ['fmt', '--no-config', ...flags, '--write', file], { cwd: directory, encoding: 'utf8' });
    const actual = fs.readFileSync(file); fs.writeFileSync(path.join(directory, `pass-${pass}.vue`), actual);
    row.passes.push({ pass, status: result.status, signal: result.signal, error: result.error?.message ?? null, stdout: result.stdout, stderr: result.stderr, output: bytes(actual), minified: minify(actual), exactFixedBytes: actual.equals(expected) });
  }
  const checked = captureSpawn(cli, ['fmt', '--no-config', ...flags, '--check', file], { cwd: directory, encoding: 'utf8' });
  row.finalCheck = { status: checked.status, signal: checked.signal, error: checked.error?.message ?? null, stdout: checked.stdout, stderr: checked.stderr, preservedBytes: fs.readFileSync(file).equals(expected) };
  row.fixedMatches = row.passes.every(p => p.status === 0 && p.signal === null && p.error === null && p.exactFixedBytes && p.minified.error === null && p.minified.output === row.inputMinified.output && p.minified.warnings.length === 0) && checked.status === 0 && checked.signal === null && !checked.error && row.finalCheck.preservedBytes;
  rows.push(row);
  fs.writeFileSync(path.join(output, 'css-raw.json'), JSON.stringify({ mode: 'raw-observation-only', acceptance: null, rows }, null, 2) + '\n');
}
