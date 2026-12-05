import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { command, save, sha } from './io.mjs';

const [root, output] = process.argv.slice(2), require = createRequire(path.join(root, 'package.json'));
const lightningcss = require('lightningcss'), fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const bytes = data => ({ utf8: data.toString('utf8'), bytes: data.length, sha256: sha(data) });
function minify(data) {
  try {
    const match = data.toString('utf8').match(/^<style>\n([\s\S]*)<\/style>\n$/); assert(match);
    const result = lightningcss.transform({ filename: 'App.css', code: Buffer.from(match[1]), minify: true });
    return { output: result.code.toString('utf8'), warnings: result.warnings, error: null };
  } catch (error) { return { output: null, warnings: null, error: error.message }; }
}
function outputBytes(file) {
  try { const data = fs.readFileSync(file); return { output: bytes(data), minified: minify(data), readError: null }; }
  catch (error) { return { output: null, minified: null, readError: error.message }; }
}
const rows = [];
fs.mkdirSync(output, { recursive: true });
for (const [id, flags] of [['css-indent', ['--vue-indent-script-and-style=true']], ['css-declined', []]]) {
  const directory = path.join(output, id), input = fs.readFileSync(path.join(fixtures, id, 'App.vue.txt'));
  const expected = fs.readFileSync(path.join(fixtures, id, 'reference.expected.txt')), file = path.join(directory, 'App.vue');
  const row = { id, input: bytes(input), expected: bytes(expected), inputMinified: minify(input), expectedMinified: minify(expected), passes: [], error: null };
  try {
    fs.mkdirSync(directory); fs.writeFileSync(file, input);
    for (let pass = 1; pass <= 3; pass++) {
      const result = command(directory, `write-${pass}`, path.join(root, 'node_modules/.bin/vize'), ['fmt', '--no-config', ...flags, '--write', file], { cwd: directory });
      const actual = outputBytes(file); if (actual.output) fs.copyFileSync(file, path.join(directory, `pass-${pass}.vue`));
      row.passes.push({ pass, ...result, ...actual });
    }
    row.finalCheck = { ...command(directory, 'final-check', path.join(root, 'node_modules/.bin/vize'), ['fmt', '--no-config', ...flags, '--check', file], { cwd: directory }), ...outputBytes(file) };
  } catch (error) { row.error = { message: error.message, stack: error.stack }; }
  rows.push(row); save(path.join(output, 'css-raw.json'), { acceptance: null, rows });
}
