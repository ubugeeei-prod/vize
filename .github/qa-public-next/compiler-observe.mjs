import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal } from 'node:util';

const [root, output] = process.argv.slice(2);
const require = createRequire(path.join(root, 'package.json'));
const native = require('@vizejs/native');
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
fs.mkdirSync(output, { recursive: true });
const results = [];
const save = () => fs.writeFileSync(path.join(output, 'compiler-raw.json'), JSON.stringify({ mode: 'raw-observation-only', acceptance: null, results }, null, 2) + '\n');
function compile(group, name, options, expectedErrors) {
  const source = fs.readFileSync(path.join(fixtures, group, name + '.vue.txt'), 'utf8');
  const row = { group, name, source, options, result: null, error: null, fixedMatches: false };
  try {
    row.result = native.compileSfc(source, { filename: 'Layout.vue', ...options });
    row.fixedMatches = equal(row.result.errors, expectedErrors) && equal(row.result.warnings, []) && row.result.code === '';
  } catch (error) { row.error = { message: error.message, stack: error.stack }; }
  results.push(row); save();
}
for (const name of ['Emits', 'Options', 'Slots', 'Expose']) for (const options of [{}, { ssr: true }, { vapor: true }, { isProd: true }]) {
  compile('singleton', `Duplicate${name}`, options, [`duplicate define${name}() call`]);
}
for (const [name, model] of [['DuplicateDefault', 'modelValue'], ['DuplicateExplicitDefault', 'modelValue'], ['DuplicateNamed', 'count']]) for (const options of [{}, { isProd: true }, { ssr: true }, { vapor: true }]) {
  compile('model', name, options, [`duplicate model name "${model}"`]);
}
const source = fs.readFileSync(path.join(fixtures, 'model/Layout.vue.txt'), 'utf8');
const expectedModule = fs.readFileSync(path.join(fixtures, 'model/module.expected.txt'));
const pinnedSha256 = '52807a4c22adf3fa5cd3e4beaa1072786907d1b15ef4653dd1bc7bd4dd3d348d';
assert.equal(createHash('sha256').update(expectedModule).digest('hex'), pinnedSha256);
const control = { group: 'model', name: 'ValidSsr', source, options: { filename: 'Layout.vue', ssr: true }, result: null, error: null, fixedMatches: false };
try {
  control.result = native.compileSfc(source, control.options);
  control.generatedSha256 = createHash('sha256').update(control.result.code).digest('hex');
  control.fixedMatches = equal(control.result.errors, []) && equal(control.result.warnings, []) && control.generatedSha256 === pinnedSha256 && Buffer.from(control.result.code).equals(expectedModule);
  fs.writeFileSync(path.join(output, 'model-valid-ssr.mjs'), control.result.code);
} catch (error) { control.error = { message: error.message, stack: error.stack }; }
results.push(control); save();
assert.equal(results.length, 29);
