import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { command, read, save, sha } from './io.mjs';

const [root, output, version] = process.argv.slice(2), scripts = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(scripts, 'fixtures'), results = [];
fs.mkdirSync(output, { recursive: true });
function collect(group, name, options, expectedErrors, control = false) {
  const id = `${group}-${name}-${results.length}`, source = fs.readFileSync(path.join(fixtures, group, name + '.vue.txt'), 'utf8');
  const inputFile = path.join(output, id + '.input.json'), outputFile = path.join(output, id + '.result.json');
  save(inputFile, { id, source, options: { filename: 'Layout.vue', ...options } });
  const execution = command(output, id, processExec, [path.join(scripts, 'compile-one.mjs'), root, inputFile, outputFile, version], { cwd: root });
  let packet = null, packetError = null;
  try { packet = read(outputFile); } catch (error) { packetError = error.message; }
  results.push({ id, group, name, sourceSha256: sha(source), options: { filename: 'Layout.vue', ...options }, expectedErrors, control, process: execution, packet, packetError });
  save(path.join(output, 'compiler-raw.json'), { acceptance: null, results });
}
const processExec = process.execPath;
for (const name of ['Emits', 'Options', 'Slots', 'Expose']) for (const options of [{}, { ssr: true }, { vapor: true }, { isProd: true }]) collect('singleton', `Duplicate${name}`, options, [`duplicate define${name}() call`]);
for (const [name, model] of [['DuplicateDefault', 'modelValue'], ['DuplicateExplicitDefault', 'modelValue'], ['DuplicateNamed', 'count']]) for (const options of [{}, { isProd: true }, { ssr: true }, { vapor: true }]) collect('model', name, options, [`duplicate model name "${model}"`]);
collect('model', 'Layout', { ssr: true }, [], true);
assert.equal(results.length, 29);
