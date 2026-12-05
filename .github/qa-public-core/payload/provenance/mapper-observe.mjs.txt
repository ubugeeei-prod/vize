import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureSpawn } from './capture-child.mjs';
import { isDeepStrictEqual } from 'node:util';

const [root, output] = process.argv.slice(2);
const stored = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/mapper-required-props');
function hydrate(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const item of fs.readdirSync(source, { withFileTypes: true })) {
    const target = path.join(destination, item.name.replace(/\.txt$/, ''));
    if (item.isDirectory()) hydrate(path.join(source, item.name), target);
    else fs.copyFileSync(path.join(source, item.name), target);
  }
}
hydrate(stored, output);
const original = JSON.parse(fs.readFileSync(path.join(output, 'tsconfig.json'), 'utf8'));
const message = "Property 'index' is missing in type '{ item: number; }' but required in type '{ item: number; index: number; }'.";
const expected = ['src/Missing.vue(5,12):TS2741', 'src/Spread.vue(5,12):TS2741'].map(anchor => ({ anchor, message }));
const rows = [];
for (const noImplicitAny of [true, false]) for (const control of [false, true]) {
  const config = { ...original, compilerOptions: { ...original.compilerOptions, noImplicitAny }, ...(control ? { include: ['src/Valid.vue'] } : {}) };
  const configFile = path.join(output, 'tsconfig.json'); fs.writeFileSync(configFile, JSON.stringify(config));
  const result = captureSpawn(path.join(root, 'node_modules/.bin/tsc'), ['--runExternalCode', '--noEmit', '--pretty', 'false', '-p', configFile], { cwd: output, encoding: 'utf8' });
  const headers = [...result.stdout.matchAll(/^(.+\.vue\(\d+,\d+\)): error (TS\d+): (.+)$/gm)].map(match => ({ anchor: `${match[1]}:${match[2]}`, message: match[3] }));
  const healthy = result.signal === null && !result.error && result.stderr === '';
  rows.push({ noImplicitAny, control, config, status: result.status, signal: result.signal, error: result.error?.message ?? null, stdout: result.stdout, stderr: result.stderr, diagnostics: headers,
    fixedMatches: healthy && (control ? result.status === 0 && result.stdout === '' : result.status === 2 && isDeepStrictEqual(headers, expected) && result.stdout.split('\n').filter(line => /error TS\d+/.test(line)).length === 2),
  });
  fs.writeFileSync(path.join(output, 'mapper-raw.json'), JSON.stringify({ mode: 'raw-observation-only', acceptance: null, rows }, null, 2) + '\n');
}
