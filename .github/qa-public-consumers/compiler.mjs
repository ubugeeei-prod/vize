import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const require = createRequire(path.join(root, 'package.json'));
const { compileSfc } = require('@vizejs/native');
const source = "<script setup>\nconst a = defineProps(['first'])\nconst b = defineProps(['second'])\n</script>\n<template>{{ a.first }}{{ b.second }}</template>";
const results = [{}, { ssr: true }, { vapor: true }, { isProd: true }].map(options => ({ options, result: compileSfc(source, options) }));
const positiveSource = '<script setup lang="ts">function defineProps(v: string[]) { return v[0] }; const a=defineProps!([\'first\']); const b=(defineProps as typeof defineProps)([\'second\']);</script><template><p>{{a}}{{b}}</p></template>';
const positiveResults = [];
for (const [name, options] of [['default', {}], ['isTsFalse', { isTs: false }]]) {
  const result = compileSfc(positiveSource, options);
  const generatedFile = path.join(root, `compiler-typed-control-${name}.mjs`);
  fs.writeFileSync(generatedFile, result.code);
  const row = { name, options, result, generatedFile, generatedSha256: createHash('sha256').update(result.code).digest('hex'), passed: false };
  try {
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    assert.equal(typeof result.code, 'string');
    assert.notEqual(result.code.length, 0);
    // Import the original native ESM in the fresh installed consumer unchanged.
    const { default: component } = await import(pathToFileURL(generatedFile).href);
    assert.equal(typeof component.setup, 'function');
    const setup = component.setup({}, { expose() {} });
    row.values = { a: setup.a, b: setup.b };
    assert.deepEqual(row.values, { a: 'first', b: 'second' });
    row.passed = true;
  } catch (error) { row.error = { message: error.message, stack: error.stack }; }
  positiveResults.push(row);
}
console.log(JSON.stringify({ source, results, positiveControl: { source: positiveSource, results: positiveResults } }, null, 2));
