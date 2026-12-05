import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { scripts, root, version, save, hash, run, requireSuccess, caseResult, probe, install } from './evidence.mjs';

install({ vize: version, lightningcss: '1.33.0' });
run('registry-lightningcss', 'npm', ['view', 'lightningcss@1.33.0', 'version', 'dist', '--json']);
const cli = path.join(root, 'node_modules/.bin/vize');
const cliVersion = run('cli-version', cli, ['--version']);
requireSuccess(cliVersion, 'Published formatter CLI');
assert.match(cliVersion.stdout, new RegExp(`\\b${version.replaceAll('.', '\\.')}\\b`));
await probe('formatter-css-escaped-newline', () => {
  const input = ['<style>', 'a {', '  content: "a\\', 'b";', '}', '</style>', ''].join('\n');
  const broken = ['<style>', '  a {', '    content: "a\\', '  b";', '  }', '</style>', ''].join('\n');
  const originalFile = path.join(root, 'Original.vue');
  const outputFile = path.join(root, 'App.vue');
  fs.writeFileSync(originalFile, input);
  fs.writeFileSync(outputFile, input);
  save('formatter-css-input.vue', input);
  const formatted = run('formatter-css-write', cli, ['fmt', '--no-config', '--vue-indent-script-and-style=true', '--write', outputFile]);
  if (formatted.status !== 0) run('formatter-css-help', cli, ['fmt', '--help']);
  const output = fs.readFileSync(outputFile, 'utf8');
  save('formatter-css-output.vue', output);
  save('formatter-css-bytes.json', { input: { text: input, bytes: Buffer.byteLength(input), sha256: hash(originalFile) }, output: { text: output, bytes: Buffer.byteLength(output), sha256: hash(outputFile) }, expectedBroken: { text: broken, bytes: Buffer.byteLength(broken) }, status: formatted.status, signal: formatted.signal, cliVersion: cliVersion.stdout.trim() });
  const raw = run('formatter-css-semantics', process.execPath, [path.join(scripts, 'formatter-css-oracle.mjs'), root]);
  requireSuccess(raw, 'Actual public Lightning CSS oracle');
  const semantic = JSON.parse(raw.stdout);
  save('formatter-css-semantics.json', semantic);
  const healthy = formatted.status === 0 && formatted.signal === null && !formatted.error && semantic.lightningcss === '1.33.0' && semantic.input.code === 'a{content:"ab"}' && equal(semantic.input.warnings, []) && equal(semantic.output.warnings, []);
  const result = { cliStatus: formatted.status, input, output, inputBytes: Buffer.byteLength(input), outputBytes: Buffer.byteLength(output), semantic };
  // This one-off calibrates only the supplied public baseline; a fixed-output
  // byte oracle will be reviewed when the product PR has its final head.
  caseResult('formatter-css-escaped-newline', result, false, healthy && output === broken && semantic.output.code === 'a{content:"a  b"}');
});
