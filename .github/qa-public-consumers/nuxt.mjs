import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { scripts, root, version, expectations, save, read, run, requireSuccess, caseResult, probe, install } from './evidence.mjs';

fs.cpSync(path.join(scripts, 'nuxt'), root, { recursive: true });
requireSuccess(run('nuxt-prepare', process.execPath, [path.join(root, 'prepare.mjs'), version]), 'Prepare exact public Nuxt consumer');
const prepared = read(path.join(root, 'package.json'));
install({ ...prepared.dependencies, ...prepared.devDependencies });
await probe('nuxt-types-14455', () => {
  const baseline = expectations.cases['nuxt-types-14455'].state === 'known-red';
  const result = run('nuxt-types', process.execPath, [path.join(root, 'types-smoke.mjs'), ...(baseline ? ['--baseline'] : [])]);
  for (const file of ['types-receipt.json', 'tsconfig.types.json', 'public-disabled-config.fixture.ts']) if (fs.existsSync(path.join(root, file))) save(`nuxt-${file}`, fs.readFileSync(path.join(root, file), 'utf8'));
  const receipt = read(path.join(root, 'types-receipt.json'));
  assert.equal(receipt.package, '@vizejs/nuxt');
  assert.equal(receipt.version, version);
  assert.equal(receipt.typescript, '6.0.3');
  const healthy = result.status === 0 && result.signal === null && !result.error && result.stderr === '';
  const codes = receipt.diagnostics.map(row => row.code);
  caseResult('nuxt-types-14455', receipt, healthy && receipt.passed === true && equal(receipt.diagnostics, []), healthy && receipt.passed === false && equal(codes, [2559, 2559, 2559, 2559]));
});
const result = run('nuxt-ssr', process.execPath, [path.join(root, 'smoke.mjs')], { timeout: 300000 });
if (fs.existsSync(path.join(root, 'raw'))) for (const file of fs.readdirSync(path.join(root, 'raw'))) fs.copyFileSync(path.join(root, 'raw', file), path.join(process.env.RUNNER_TEMP, 'public-evidence-nuxt', file));
requireSuccess(result, 'Nuxt raw observation');
const receipt = read(path.join(root, 'receipt.json'));
save('nuxt-receipt.json', receipt);
assert.equal(receipt.version, version);
const markers = { composer: 'local welcome|en|7', exported: 'authored:welcome', computed: 'en', initializer: 'global welcome|en' };
for (const [page, marker] of Object.entries(markers)) {
  const row = receipt.results.find(row => row.page === page);
  assert(row, `Missing Nuxt route observation: ${page}`);
  const fixed = row.status === 200 && row.value === marker && !row.error;
  const knownRed = !row.error && (
    page === 'composer' ? row.status === 500 && row.symptoms.includes('count is not defined') :
    page === 'exported' ? row.status === 200 && row.value === 'global welcome' :
    page === 'computed' ? row.status === 500 && row.symptoms.includes("Cannot access '$t' before initialization") :
    page === 'initializer' ? row.status === 200 && row.value === 'localLabel|en' : false
  );
  caseResult(`nuxt-${page}`, row, fixed, knownRed);
}
