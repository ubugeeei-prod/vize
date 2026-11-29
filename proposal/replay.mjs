import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const [sourceArgument, imageArgument, outputArgument] = process.argv.slice(2);
const source = fs.realpathSync(sourceArgument);
const image = fs.realpathSync(imageArgument);
const output = path.resolve(outputArgument);
fs.mkdirSync(output, { recursive: true });
assert.equal(process.platform, 'linux');
assert.equal(process.arch, 'x64');
assert.equal(process.version, 'v24.14.0');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => {
  const r = spawnSync('git', ['--no-replace-objects', ...args], { cwd: source, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
assert.equal(git('rev-parse', 'HEAD'), 'fc7f17d3ea0d3c49ae23f7f01b95cc8639568951');
assert.equal(git('rev-parse', 'HEAD^{tree}'), '91bd4dd0fc81d545839a2498859b073427c2c819');
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');
assert.equal(digest(fs.readFileSync(path.join(image, 'vize'))), 'c39404cf49792f3b54f31dda9e0370f42ba200fa56c635b70223f3259c92264e');
const moduleFile = relative => pathToFileURL(path.join(source, relative)).href;
const { loadHistoryManifest, runHistoryPack } = await import(moduleFile('tests/differential/lsp-history.ts'));
const { sourceLspRuntimeEnvironment } = await import(moduleFile('tests/tooling/support/lsp/runtime-environment.ts'));
const { manifest, cases } = loadHistoryManifest(source);
assert.equal(cases.length, 342);
const providerEnvironment = sourceLspRuntimeEnvironment(source);
assert.equal(typeof providerEnvironment.CORSA_PATH, 'string');
const runtimePath = fs.realpathSync(providerEnvironment.CORSA_PATH);
const providerPackage = path.resolve(runtimePath, '../../package.json');
const metadata = JSON.parse(fs.readFileSync(providerPackage, 'utf8'));
assert.equal(metadata.name, '@typescript/typescript-linux-x64');
const trackedFiles = [
  'pnpm-lock.yaml', 'tests/package.json',
  'tests/differential/lsp-history.ts', 'tests/differential/lsp-history-values.ts',
  'tests/differential/lsp-wire.ts', 'tests/differential/lsp-manifest.ts',
  'tests/tooling/support/lsp/runtime-environment.ts',
  'tests/_fixtures/differential/lsp-history/manifest.json',
  ...manifest.cases.flatMap(entry => [
    'tests/_fixtures/differential/lsp-history/' + entry.case,
    'tests/_fixtures/differential/lsp-history/' + entry.case.replace(/case\.json$/, 'expected.json'),
  ]),
];
const originalInputs = trackedFiles.map(relative => ({ path: relative, sha256: digest(fs.readFileSync(path.join(source, relative))) }));
const driverBytes = fs.readFileSync(fileURLToPath(import.meta.url));
const provenance = {
  schema: 'vize.lsp.history.historical-artifact-replay', version: 1,
  classification: 'diagnostic replay; does not supersede the original failed job or qualify a new source',
  source: git('rev-parse', 'HEAD'), sourceTree: git('rev-parse', 'HEAD^{tree}'),
  originalRun: '46204972986', originalJob: '141166822548', originalArtifact: 15286784017,
  observerRun: process.env.GITHUB_RUN_ID, observerAttempt: process.env.GITHUB_RUN_ATTEMPT,
  observerWorkflowSha: process.env.GITHUB_SHA,
  driverSha256: digest(driverBytes),
  executableSha256: digest(fs.readFileSync(path.join(image, 'vize'))),
  node: { version: process.version, executable: fs.realpathSync(process.execPath) },
  provider: { package: metadata, packagePath: providerPackage, packageSha256: digest(fs.readFileSync(providerPackage)), binaryPath: runtimePath, binarySha256: digest(fs.readFileSync(runtimePath)) },
  harness: { method: 'original runHistoryPack', concurrency: 6, sessions: cases.length },
  observerDifference: 'Runs the entire original history pack once without the other fifty tooling files sharing the historical worker. No harness source is overlaid or edited.',
  inputs: originalInputs,
};
fs.writeFileSync(path.join(output, 'provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
fs.writeFileSync(path.join(output, 'whole-expected.json'), JSON.stringify(cases.map(({ data, expected }) => ({ id: data.id, case: data, expected })), null, 2) + '\n');
let results;
try {
  results = await runHistoryPack(path.join(image, 'vize'), 6, source);
  fs.writeFileSync(path.join(output, 'whole-actual.json'), JSON.stringify(results, null, 2) + '\n');
  const failures = results.filter(result => !result.equal);
  fs.writeFileSync(path.join(output, 'whole-differences.json'), JSON.stringify(failures.map(actual => ({ expected: cases.find(item => item.data.id === actual.id)?.expected, ...actual })), null, 2) + '\n');
  assert.deepEqual(failures.map(failure => failure.id), [], 'Original history expected records must remain equal.');
} finally {
  const after = originalInputs.map(({ path: relative }) => ({ path: relative, sha256: digest(fs.readFileSync(path.join(source, relative))) }));
  fs.writeFileSync(path.join(output, 'inputs-after.json'), JSON.stringify(after, null, 2) + '\n');
  assert.deepEqual(after, originalInputs, 'Historical input bytes changed during observation.');
  assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');
}
