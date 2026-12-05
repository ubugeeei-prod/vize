import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isDeepStrictEqual as equal } from 'node:util';
import { scripts, root, version, expectations, save, read, hash, run, requireSuccess, caseResult, probe, install } from './evidence.mjs';

install({ vize: version, '@vizejs/native': version, vue: '3.5.45', '@vue/compiler-ssr': '3.5.45', '@vue/server-renderer': '3.5.45', typescript: '7.1.0-beta' });
const cli = path.join(root, 'node_modules/.bin/vize');
const require = createRequire(path.join(root, 'package.json'));
const cliVersion = run('cli-version', cli, ['--version']);
requireSuccess(cliVersion, 'Published CLI');
assert.match(cliVersion.stdout, new RegExp(`\\b${version.replaceAll('.', '\\.')}\\b`));
const images = [];
function imageIdentities(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) imageIdentities(file);
    else if (entry.isFile() && (entry.name.endsWith('.node') || entry.name === 'vize')) images.push({ file: path.relative(root, file), bytes: fs.statSync(file).size, sha256: hash(file) });
  }
}
imageIdentities(path.join(root, 'node_modules/@vizejs'));
save('binary-identities.json', { cli: { path: fs.realpathSync(cli), sha256: hash(fs.realpathSync(cli)), version: cliVersion.stdout.trim() }, native: { entry: require.resolve('@vizejs/native'), sha256: hash(require.resolve('@vizejs/native')) }, images });

// NAPI semantic errors are public; SfcError.loc is not exposed by this API.
await probe('compiler-14438', () => {
const raw = run('compiler-native', process.execPath, [path.join(scripts, 'compiler.mjs'), root]);
requireSuccess(raw, 'Published NAPI observation');
const observation = JSON.parse(raw.stdout);
const compiled = observation.results;
save('compiler-native.json', observation);
assert.deepEqual(compiled.map(row => row.options), [{}, { ssr: true }, { vapor: true }, { isProd: true }]);
const positive = observation.positiveControl;
save('compiler-typed-control.vue', positive.source);
assert.equal(positive.source, expectations.cases['compiler-14438'].positiveControl.source);
for (const row of positive.results) if (fs.existsSync(row.generatedFile)) save(path.basename(row.generatedFile), fs.readFileSync(row.generatedFile, 'utf8'));
const positiveHealthy = positive.results.length === 2 && equal(positive.results.map(row => row.options), [{}, { isTs: false }]) && positive.results.every(row => row.passed === true && equal(row.values, { a: 'first', b: 'second' }) && equal(row.result.errors, []) && equal(row.result.warnings, []) && typeof row.result.code === 'string' && row.result.code.length > 0 && hash(row.generatedFile) === row.generatedSha256);
caseResult('compiler-14438', observation, positiveHealthy && compiled.every(({ result }) => equal(result.errors, ['duplicate defineProps() call']) && result.code === '' && equal(result.warnings, [])), positiveHealthy && compiled.every(({ result }) => equal(result.errors, []) && equal(result.warnings, []) && typeof result.code === 'string' && result.code.length > 0 && result.code.includes('export default')));
});

await probe('compiler-14446', () => {
  const raw = run('compiler-slotted-ssr', process.execPath, [path.join(scripts, 'slot-runtime-public.cjs'), root]);
  requireSuccess(raw, 'Public native real Vue SSR observation');
  const result = JSON.parse(raw.stdout);
  save('compiler-slotted-ssr.json', result);
  const healthy = result.oracleMatchesPinnedHtml === true && result.evaluationError === null && equal(result.raw.errors, []) && equal(result.raw.warnings, []) && equal(result.actual?.warnings, []);
  const expectedBrokenHtml = result.reference.html.replaceAll(' data-v-child-s', '');
  caseResult('compiler-14446', result, healthy && result.equal === true, healthy && result.equal === false && result.actual?.html === expectedBrokenHtml);
});

await probe('compiler-14415', () => {
  const raw = run('compiler-textarea-ssr', process.execPath, [path.join(scripts, 'textarea-runtime-public.cjs'), root]);
  requireSuccess(raw, 'Public native textarea Vue SSR observation');
  const result = JSON.parse(raw.stdout);
  save('compiler-textarea-ssr.json', result);
  const healthy = result.oracleMatchesPinnedHtml === true && result.evaluationError === null && equal(result.raw.errors, []) && equal(result.raw.warnings, []) && equal(result.actual?.warnings, []);
  const fixedHtml = '<div><textarea>a &amp; &lt;b&gt;</textarea></div>';
  const beforeHtml = '<div><textarea value="a &amp; <b>"></textarea></div>';
  caseResult('compiler-14415', result, healthy && result.equal === true && result.actual?.html === fixedHtml, healthy && result.knownBeforeManifestation === true && result.equal === false && result.actual?.html === beforeHtml);
});

await probe('formatter-14433', () => {
const formatter = path.join(root, 'formatter');
fs.mkdirSync(formatter);
const original = '<script lang="coffee">\nx = \'a #{b}\'\n</script>\n';
const broken = '<script lang="coffee">\nx = "a #{b}";\n</script>\n';
const coffeeFile = path.join(formatter, 'App.vue');
fs.writeFileSync(coffeeFile, original);
const checked = run('formatter-check', cli, ['fmt', '--no-config', '--check', coffeeFile]);
assert.equal(fs.readFileSync(coffeeFile, 'utf8'), original, '--check must preserve source bytes');
const written = run('formatter-write', cli, ['fmt', '--no-config', '--write', coffeeFile]);
const formatted = fs.readFileSync(coffeeFile, 'utf8');
save('formatter-result.json', { original, formatted, checked: checked.status, written: written.status });
caseResult('formatter-14433', { original, formatted, check: checked.status, write: written.status }, checked.status === 0 && written.status === 0 && formatted === original, checked.status === 1 && written.status === 0 && formatted === broken);
});

await probe('linter-14435', () => {
const lintRoot = path.join(root, 'linter');
fs.mkdirSync(lintRoot);
const names = ['MarkedComponent.ts', 'Mixed.ts', 'OrdinaryConfig.ts', 'SetupConfig.vue'];
for (const name of names) fs.copyFileSync(path.join(scripts, 'fixtures/linter', name + '.txt'), path.join(lintRoot, name));
fs.writeFileSync(path.join(lintRoot, 'lint.json'), JSON.stringify({ vue: { linter: { preset: 'incremental', rules: { 'script/return-in-computed-property': 'error' } } } }));
const lint = run('linter', cli, ['lint', '--config', path.join(lintRoot, 'lint.json'), '--format', 'json', ...names.map(name => path.join(lintRoot, name))]);
const lintPacket = JSON.parse(lint.stdout);
const normalized = lintPacket.map(row => ({ ...row, file: path.basename(row.file) }));
save('linter-normalized.json', normalized);
const lintHealthy = lint.status === 1 && lint.signal === null && !lint.error && lint.stderr === '';
caseResult('linter-14435', normalized, lintHealthy && equal(normalized, read(path.join(scripts, 'fixtures/linter/fixed-green.json'))), lintHealthy && equal(normalized, read(path.join(scripts, 'fixtures/linter/known-red.json'))));
});

function hydrate(sourceDirectory, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const item of fs.readdirSync(sourceDirectory, { withFileTypes: true })) {
    const sourceFile = path.join(sourceDirectory, item.name);
    const outputFile = path.join(destination, item.name.replace(/\.txt$/, ''));
    if (item.isDirectory()) hydrate(sourceFile, outputFile);
    else fs.copyFileSync(sourceFile, outputFile);
  }
}
for (const [fixture, id, expected] of [
  ['mapper-required-props', 'mapper-14436', ['src/Missing.vue(5,12):TS2741', 'src/Spread.vue(5,12):TS2741']],
  ['mapper-slot-name', 'mapper-14441', ['src/GenericConcrete.vue(4,23):TS2339', 'src/LiteralKeysInvalid.vue(4,23):TS2339', 'src/MappedInvalid.vue(6,23):TS2339', 'src/MappedOpenInvalid.vue(6,23):TS2339', 'src/Unknown.vue(4,23):TS2339']],
]) {
  await probe(id, () => {
  const project = path.join(root, fixture);
  hydrate(path.join(scripts, 'fixtures', fixture), project);
  const configFile = path.join(project, 'tsconfig.json');
  const config = read(configFile);
  const observations = [];
  for (const noImplicitAny of [true, false]) {
    fs.writeFileSync(configFile, JSON.stringify({ ...config, compilerOptions: { ...config.compilerOptions, noImplicitAny } }));
    const result = run(`${id}-${noImplicitAny}`, path.join(root, 'node_modules/.bin/tsc'), ['--runExternalCode', '--noEmit', '--pretty', 'false', '-p', configFile], { cwd: project });
    const headers = [...result.stdout.matchAll(/^(.+\.vue\(\d+,\d+\)): error (TS\d+): (.+)$/gm)].map(match => ({ anchor: `${match[1]}:${match[2]}`, message: match[3] }));
    observations.push({ noImplicitAny, status: result.status, signal: result.signal, error: result.error?.message ?? null, stdout: result.stdout, stderr: result.stderr, diagnostics: headers });
  }
  save(`${id}-raw.json`, observations);
  const healthy = row => row.signal === null && row.error === null && row.stderr === '';
  const isFixed = row => healthy(row) && row.status === 2 && equal(row.diagnostics.map(item => item.anchor).sort(), expected) && row.stdout.split('\n').filter(line => /error TS\d+/.test(line)).length === expected.length;
  const isKnownRed = row => healthy(row) && row.status === 0 && row.stdout === '';
  caseResult(id, observations, observations.every(isFixed), observations.every(isKnownRed));
  });
}

await probe('lsp-14431', () => {
const lsp = run('lsp', process.execPath, [path.join(scripts, 'lsp.mjs'), cli]);
requireSuccess(lsp, 'LSP raw observation');
const wire = JSON.parse(lsp.stdout);
save('lsp-wire.json', wire);
const requestErrors = wire.requests.map(row => row.response);
const expectedErrors = [0, 'request-雪', 3].map(id => ({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }));
const lspExpected = expectations.cases['lsp-14431'];
const infoMessages = wire.stderr.split('\n').filter(Boolean).map(line => line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s+INFO /, ''));
const responseIds = wire.messages.filter(message => Object.hasOwn(message, 'id') && !Object.hasOwn(message, 'method')).map(message => message.id);
const lspHealthy = wire.initialized && equal(wire.shutdown, { jsonrpc: '2.0', id: 4, result: null }) && equal(wire.exit, { code: 0, signal: null }) && equal(infoMessages, lspExpected.normalInfoMessages) && wire.processError === null && wire.buffered === 0;
caseResult('lsp-14431', wire, lspHealthy && equal(requestErrors, expectedErrors) && wire.requests.every(row => row.timedOut === false) && equal(responseIds, [1, 0, 'request-雪', 3, 4]), lspHealthy && equal(wire.requests, lspExpected.baselineRequests) && equal(responseIds, [1, 3, 4]));
});

await probe('vite-14434', () => {
const viteRoot = path.join(process.env.RUNNER_TEMP, 'public-consumer-vite');
// The catalog alias has version0.1.24, outside the public plugin's Vite peers.
// Stock Vite8.0.0 matches those peers; Content Mapper remains on TS7.
// Each is installed normally in its own fresh consumer, without peer bypasses.
install({ '@vizejs/vite-plugin': version, '@vizejs/native': version, vue: '3.5.45', typescript: '6.0.3', vite: '8.0.0' }, viteRoot, 'npm-install-vite');
const vite = run('vite-ce', process.execPath, [path.join(scripts, 'published-vite-ce-smoke.mjs'), viteRoot, version]);
const outputFile = path.join(viteRoot, 'qa-14434/dist/widget.mjs');
if (fs.existsSync(outputFile)) save('vite-widget.mjs', fs.readFileSync(outputFile, 'utf8'));
// A build/import exception is never the missing styles regression.
const viteReceipt = path.join(viteRoot, 'qa-14434/result.json');
const styles = fs.existsSync(viteReceipt) ? read(viteReceipt) : null;
caseResult('vite-14434', { status: vite.status, result: styles }, vite.status === 0 && styles?.observed === 'fixed-green', vite.status === 0 && styles?.observed === 'known-red');
});
