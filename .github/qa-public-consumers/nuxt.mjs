import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { scripts, root, version, save, read, run, requireSuccess, caseResult, install } from './evidence.mjs';

fs.cpSync(path.join(scripts, 'nuxt'), root, { recursive: true });
requireSuccess(run('nuxt-prepare', process.execPath, [path.join(root, 'prepare.mjs'), version]), 'Prepare exact public Nuxt consumer');
install(read(path.join(root, 'package.json')).dependencies);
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
