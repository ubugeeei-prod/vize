import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = process.argv[2];
const require = createRequire(path.join(root, 'package.json'));
const { transform } = require('lightningcss');
const metadata = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/lightningcss/package.json'), 'utf8'));
const rows = {};
for (const [name, filename] of [['input', 'Original.vue'], ['first', 'First.vue'], ['second', 'Second.vue'], ['referenceCorrect', 'ExpectedCorrect.vue']]) {
  const source = fs.readFileSync(path.join(root, filename), 'utf8');
  const match = /^<style>\n([\s\S]*)<\/style>\n$/.exec(source);
  assert(match, 'Complete expected style SFC boundary');
  const result = transform({ filename: 'App.css', code: Buffer.from(match[1]), minify: true });
  rows[name] = { body: match[1], code: result.code.toString('utf8'), warnings: result.warnings };
}
console.log(JSON.stringify({ lightningcss: metadata.version, ...rows }, null, 2));
