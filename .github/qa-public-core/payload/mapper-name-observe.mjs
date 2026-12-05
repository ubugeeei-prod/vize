import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { command, hydrate, read, save, sha } from './io.mjs';

const [root, output] = process.argv.slice(2), scripts = path.dirname(fileURLToPath(import.meta.url));
const pins = read(path.join(scripts, 'source-pins.json')).cm41, rows = [];
fs.mkdirSync(output, { recursive: true });
for (const { newline, noImplicitAny } of pins.conditions) {
  const id = `${newline}-${noImplicitAny}`, project = path.join(output, id);
  hydrate(path.join(scripts, 'fixtures/mapper-slot-name'), project, newline);
  const original = read(path.join(project, 'tsconfig.json'));
  const config = { ...original, compilerOptions: { ...original.compilerOptions, noImplicitAny } };
  const configFile = path.join(project, 'tsconfig.json'); save(configFile, config);
  const inputs = [];
  for (const name of fs.readdirSync(path.join(project, 'src')).sort()) { const bytes = fs.readFileSync(path.join(project, 'src', name)); inputs.push({ file: 'src/' + name, bytes: bytes.length, sha256: sha(bytes) }); }
  const result = command(output, id, path.join(root, 'node_modules/.bin/tsc'), ['--runExternalCode', '--noEmit', '--pretty', 'false', '-p', configFile], { cwd: project });
  rows.push({ newline, noImplicitAny, config, inputs, ...result });
  save(path.join(output, 'mapper-name-raw.json'), { acceptance: null, comparisonContract: pins.comparisonContract, rows });
}
