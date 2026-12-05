import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { command, hydrate, save } from './io.mjs';

const [root, output] = process.argv.slice(2), scripts = path.dirname(fileURLToPath(import.meta.url));
hydrate(path.join(scripts, 'fixtures/mapper-required-props'), output);
const original = JSON.parse(fs.readFileSync(path.join(output, 'tsconfig.json'), 'utf8')), rows = [];
for (const noImplicitAny of [true, false]) for (const control of [false, true]) {
  const config = { ...original, compilerOptions: { ...original.compilerOptions, noImplicitAny }, ...(control ? { include: ['src/Valid.vue'] } : {}) };
  const configFile = path.join(output, 'tsconfig.json'); fs.writeFileSync(configFile, JSON.stringify(config));
  const result = command(output, `required-${noImplicitAny}-${control}`, path.join(root, 'node_modules/.bin/tsc'), ['--runExternalCode', '--noEmit', '--pretty', 'false', '-p', configFile], { cwd: output });
  rows.push({ noImplicitAny, control, config, ...result });
  save(path.join(output, 'mapper-raw.json'), { acceptance: null, rows });
}
