import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as family16 from '../stats-family16/statistics.ts';
import { BUILD_ARGS, KNOWN_FROZEN_HASHES, PreparationError, SOURCES, SOURCE_LOCKS,
  hashFile, prepareRegistration } from './prepare-registration.ts';
import type { ArtifactVariant, Dependencies, FrozenFiles, Options, SourceInspection } from './prepare-registration.ts';

const V = ['base', 'F4', 'F5'] as const;
let fixtureBytesWritten = 0;
function write(path: string, bytes: string): void { fixtureBytesWritten += Buffer.byteLength(bytes); writeFileSync(path, bytes); }
function writeJson(path: string, value: unknown): void { write(path, JSON.stringify(value, null, 2) + '\n'); }
function readJson(path: string): Record<string, unknown> { return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>; }
function removeOwned(path: string): void {
  const writable = (dir: string): void => { chmodSync(dir, 0o755); for (const item of readdirSync(dir, { withFileTypes: true })) if (item.isDirectory()) writable(join(dir, item.name)); };
  writable(path); rmSync(path, { recursive: true, force: true });
}
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'formatter-registration-SYNTHETIC-'));
  const snapshots: Record<ArtifactVariant | 'driver', SourceInspection> = {
    driver: { sourceSha: 'a'.repeat(40), treeSha: 'b'.repeat(40), clean: true },
    base: { sourceSha: SOURCES.base.sha, treeSha: SOURCES.base.tree, clean: true },
    F4: { sourceSha: SOURCES.F4.sha, treeSha: SOURCES.F4.tree, clean: true },
    F5: { sourceSha: SOURCES.F5.sha, treeSha: SOURCES.F5.tree, clean: true },
  };
  for (const variant of V) {
    snapshots[variant].sourceLocks = { ...SOURCE_LOCKS };
    snapshots[variant].manifests = { 'Cargo.toml': 'aa'.repeat(32), 'Cargo.lock': SOURCE_LOCKS['Cargo.lock'], '.cargo/config.toml': 'bb'.repeat(32), '.cargo/config': null };
  }
  const owners = Object.fromEntries(V.map(variant => [variant, join(root, variant)])) as Record<ArtifactVariant, string>;
  const updatePayload = (variant: ArtifactVariant): void => {
    const owner = owners[variant], payloadPath = join(owner, 'payload.json');
    const payload = existsSync(payloadPath) ? readJson(payloadPath) : {
      schema: 'vize.normal-cli-qualification-payload', version: 2, variant,
      role: variant === 'base' ? 'base' : 'head', source: SOURCES[variant].sha,
      tree: SOURCES[variant].tree, sourceLocks: { ...SOURCE_LOCKS },
    };
    const receipt = readJson(join(owner, 'build.json'));
    payload.files = ['vize', 'build.json', 'build.json.stdout.jsonl', 'build.json.stderr.txt'].map(name => ({ name, bytes: statSync(join(owner, name)).size, sha256: hashFile(join(owner, name)) }));
    const cargoArtifact = receipt.cargoArtifact as Record<string, unknown>;
    payload.compilerRecipe = { cargo: receipt.cargo, rustc: receipt.rustc, profile: receipt.profile, features: cargoArtifact.features, compilerEnvironment: receipt.compilerEnvironment };
    payload.buildReceiptBytes = statSync(join(owner, 'build.json')).size;
    writeJson(payloadPath, payload);
  };
  for (const variant of V) {
    const owner = owners[variant]; mkdirSync(owner);
    // Plain tiny text, never executable and never invoked as a product CLI.
    write(join(owner, 'vize'), `SYNTHETIC-NOT-AN-EXECUTABLE-${variant}\n`);
    write(join(owner, 'build.json.stdout.jsonl'), '{"synthetic":"all-build-output-retained"}\n');
    write(join(owner, 'build.json.stderr.txt'), 'synthetic build stderr retained\n');
    writeJson(join(owner, 'build.json'), {
      schemaVersion: 1, role: variant === 'base' ? 'base' : 'head',
      sourceSha: SOURCES[variant].sha, treeSha: SOURCES[variant].tree,
      binary: `/SYNTHETIC-ORIGINAL/${variant}/vize`, binarySha256: hashFile(join(owner, 'vize')),
      binaryBytes: statSync(join(owner, 'vize')).size, targetStartedEmpty: true, allocation: false,
      manifests: snapshots[variant].manifests,
      cargoArtifact: { fresh: false, features: ['default', 'glyph', 'maestro'] },
      profile: { name: 'ci-opt', source: 'synthetic unchanged release/ci-opt recipe', artifact: { opt_level: '3', test: false, debug_assertions: false } },
      rustc: 'rustc 1.100.0 (SYNTHETIC)\nbinary: rustc',
      cargo: { executable: 'cargo', args: [...BUILD_ARGS], version: 'cargo 1.100.0 (SYNTHETIC)' },
      compilerEnvironment: { RUSTC: null, RUSTFLAGS: null, CARGO_PROFILE_CI_OPT_LTO: null },
    });
    updatePayload(variant);
  }
  const smallFile = join(root, 'SYNTHETIC-CALLER-REVIEWED-CODE.ts'); write(smallFile, '// synthetic fixture, never executed\n');
  const bind = (path: string) => ({ path, sha256: hashFile(path) });
  const frozenFiles: FrozenFiles = {
    familyModule: bind(fileURLToPath(new URL('../stats-family16/statistics.ts', import.meta.url))),
    generator: bind(fileURLToPath(new URL('../../tools/benchmarks/scripts/generate.mjs', import.meta.url))),
    observationHelper: bind(fileURLToPath(new URL('../../tools/benchmarks/scripts/pr-performance-observation-evidence.ts', import.meta.url))),
    cacheHelper: bind(fileURLToPath(new URL('../../tools/benchmarks/scripts/pr-performance-invocation-cache.ts', import.meta.url))),
    nativeArtifactVerifier: bind(fileURLToPath(new URL('../verify-normal-artifact.ts', import.meta.url))),
    transport: bind(smallFile), protocol: bind(smallFile), formatterBuilder: bind(smallFile), collector: bind(smallFile),
    registrationHelper: bind(fileURLToPath(new URL('./prepare-registration.ts', import.meta.url))),
  };
  const options: Options = { driverSourceSha: snapshots.driver.sourceSha, driverRoot: '/SYNTHETIC-SOURCE/driver', artifactOwners: owners,
    sourceRoots: { base: '/SYNTHETIC-SOURCE/base', F4: '/SYNTHETIC-SOURCE/F4', F5: '/SYNTHETIC-SOURCE/F5' },
    frozenFiles, freezeManifest: { correctnessProtocolSha256: 'cc'.repeat(32), workloads: {
      c2: { definitionSha256: 'dd'.repeat(32), configContextSha256: 'ee'.repeat(32), sfcCount: 1000 },
      'optional-observer': { definitionSha256: 'ff'.repeat(32), configContextSha256: 'ab'.repeat(32), sfcCount: 1000 },
    } }, outputDirectory: join(root, 'registration'), neitherCandidateHasStarted: true };
  let draws = 0;
  const dependencies: Dependencies = { family16, inspectSource: (_root, role) => structuredClone(snapshots[role]),
    drawSeed: () => { draws++; return String(draws).padStart(2, '0').repeat(32); } };
  return { root, options, owners, snapshots, dependencies, draws: () => draws, updatePayload,
    changeReceipt: (variant: ArtifactVariant, change: (receipt: Record<string, unknown>) => void) => { const path = join(owners[variant], 'build.json'); const receipt = readJson(path); change(receipt); writeJson(path, receipt); updatePayload(variant); } };
}

test('valid synthetic preparation composes the exact family module and binds immutable source/correctness/workload bytes', async () => {
  const f = fixture();
  try {
    // Default dynamic import after hash validation; no caller-composed functions required.
    const { family16: _ignored, ...deps } = f.dependencies;
    const before = V.map(v => hashFile(join(f.owners[v], 'build.json')));
    const result = await prepareRegistration(f.options, deps);
    assert.equal(f.draws(), 4); assert.equal(result.registration.variants.length, 2);
    assert.equal(result.registration.analysisModuleSha256, KNOWN_FROZEN_HASHES.familyModule);
    assert.equal(result.registration.freezeManifestSha256, result.manifestSha256);
    assert.equal(result.registrationSha256, hashFile(join(result.directory, 'registration.json')));
    assert.equal(result.manifestSha256, hashFile(join(result.directory, 'manifest.json')));
    assert.equal((statSync(result.directory).mode & 0o222), 0);
    for (const path of ['manifest.json', 'registration.json', 'SHA256SUMS']) assert.equal(statSync(join(result.directory, path)).mode & 0o222, 0);
    assert.deepEqual(V.map(v => hashFile(join(f.owners[v], 'build.json'))), before);
    assert.equal(result.manifest.workloadGeneratorSha256, KNOWN_FROZEN_HASHES.generator);
    assert.deepEqual(result.manifest.correctnessAndWorkloadProtocol, f.options.freezeManifest);
    assert.ok(!('qualified' in result.manifest) && !('status' in result.manifest));
    assert.equal(result.registration.variants[0]!.binding.candidateSourceSha, SOURCES.F4.sha);
    assert.equal(result.registration.variants[1]!.binding.candidateSourceSha, SOURCES.F5.sha);
    const pipeline = result.manifest.pipeline as { driver: SourceInspection; sources: typeof SOURCES };
    assert.deepEqual(pipeline.sources, SOURCES); assert.equal(pipeline.driver.sourceSha, f.options.driverSourceSha);
  } finally { removeOwned(f.root); }
});

test('wrong source/tree/normal binary/profile/recipe/features/compiler/env/locks/code hashes reject BEFORE lotteries', async () => {
  const faults: [string, (f: ReturnType<typeof fixture>) => void][] = [
    ['native-v1', f => { const p = join(f.owners.F4, 'payload.json'), m = readJson(p); m.version = 1; writeJson(p, m); }],
    ['manifest-source', f => { const p = join(f.owners.F4, 'payload.json'), m = readJson(p); m.source = 'f'.repeat(40); writeJson(p, m); }],
    ['manifest-tree', f => { const p = join(f.owners.F5, 'payload.json'), m = readJson(p); m.tree = 'f'.repeat(40); writeJson(p, m); }],
    ['binary-bytes', f => write(join(f.owners.F4, 'vize'), 'CHANGED-NONEXECUTABLE\n')],
    ['receipt-binary', f => f.changeReceipt('F4', r => { r.binarySha256 = 'ff'.repeat(32); })],
    ['profile', f => f.changeReceipt('F4', r => { (r.profile as Record<string, unknown>).name = 'release'; })],
    ['cross-profile', f => f.changeReceipt('F4', r => { (r.profile as Record<string, unknown>).source = 'different profile source'; })],
    ['features', f => f.changeReceipt('F4', r => { (r.cargoArtifact as Record<string, unknown>).features = ['default', 'glyph', 'maestro', 'profiling']; })],
    ['compiler', f => f.changeReceipt('F4', r => { r.rustc = 'rustc 1.101.0 (wrong)'; })],
    ['environment', f => f.changeReceipt('F5', r => { r.compilerEnvironment = { RUSTFLAGS: 'changed' }; })],
    ['recipe', f => f.changeReceipt('F4', r => { (r.cargo as Record<string, unknown>).args = ['build', '--release']; })],
    ['payload-lock', f => { const p = join(f.owners.F5, 'payload.json'), m = readJson(p); (m.sourceLocks as Record<string, unknown>)['editors/zed/Cargo.lock'] = 'ff'.repeat(32); writeJson(p, m); }],
    ['actual-lock', f => { f.snapshots.F4.sourceLocks!['crates/vize_incremental/providers/graph/Cargo.lock'] = 'ff'.repeat(32); }],
    ['missing-lock', f => { delete f.snapshots.base.sourceLocks!['tests/formal/creusot/Cargo.lock']; }],
    ['actual-source', f => { f.snapshots.F4.sourceSha = 'f'.repeat(40); }],
    ['actual-tree', f => { f.snapshots.F5.treeSha = 'f'.repeat(40); }],
    ['dirty-driver', f => { f.snapshots.driver.clean = false; }],
    ['driver-sha', f => { f.snapshots.driver.sourceSha = 'c'.repeat(40); }],
    ['actual-manifests', f => { f.snapshots.F4.manifests!['Cargo.toml'] = 'ff'.repeat(32); }],
    ['known-code', f => { f.options.frozenFiles.familyModule.sha256 = 'ff'.repeat(32); }],
    ['transport-code', f => { f.options.frozenFiles.transport.sha256 = 'ff'.repeat(32); }],
    ['wrong-self', f => { f.options.frozenFiles.registrationHelper = { ...f.options.frozenFiles.transport }; }],
    ['correctness', f => { f.options.freezeManifest.correctnessProtocolSha256 = 'bad'; }],
    ['workload-size', f => { (f.options.freezeManifest.workloads.c2 as { sfcCount: number }).sfcCount = 1001; }],
    ['output-under-driver', f => { f.options.driverRoot = f.root; }],
    ['missing-output-parent', f => { f.options.outputDirectory = join(f.root, 'missing-parent', 'registration'); }],
  ];
  for (const [name, fault] of faults) {
    const f = fixture();
    try { fault(f); await assert.rejects(prepareRegistration(f.options, f.dependencies), PreparationError, name);
      assert.equal(f.draws(), 0, name); assert.equal(existsSync(f.options.outputDirectory), false, name); }
    finally { removeOwned(f.root); }
  }
});

test('duplicate/invalid injected seeds reject without retry or output, and import has no lottery side effects', async () => {
  const f = fixture();
  try {
    assert.equal(f.draws(), 0); let calls = 0;
    await assert.rejects(prepareRegistration(f.options, { ...f.dependencies, drawSeed: () => { calls++; return '11'.repeat(32); } }), /duplicate independent lottery/);
    assert.equal(calls, 2); assert.equal(existsSync(f.options.outputDirectory), false);
    await assert.rejects(prepareRegistration(f.options, { ...f.dependencies, drawSeed: () => 'bad' }), /invalid lottery/);
    assert.equal(existsSync(f.options.outputDirectory), false);
  } finally { removeOwned(f.root); }
});

test('immutable owner overwrite is rejected before consuming any further deterministic seeds', async () => {
  const f = fixture();
  try {
    const result = await prepareRegistration(f.options, f.dependencies), oldHash = hashFile(join(result.directory, 'registration.json'));
    await assert.rejects(prepareRegistration(f.options, f.dependencies), /refuse overwrite/);
    assert.equal(f.draws(), 4); assert.equal(hashFile(join(result.directory, 'registration.json')), oldHash);
  } finally { removeOwned(f.root); }
});

test('source changes during seed generation cannot become a written registration', async () => {
  const f = fixture();
  try {
    let calls = 0;
    await assert.rejects(prepareRegistration(f.options, { ...f.dependencies, drawSeed: () => {
      calls++; if (calls === 4) f.snapshots.driver.treeSha = 'f'.repeat(40);
      return String(calls).padStart(2, '0').repeat(32);
    } }), /driver changed during preparation/);
    assert.equal(calls, 4); assert.equal(existsSync(f.options.outputDirectory), false);
  } finally { removeOwned(f.root); }
});

test('bounded synthetic fixture writes stay below1MiB and never contain product corpora', () => {
  assert.ok(fixtureBytesWritten < 800 * 1024, `unexpected fixture writes: ${fixtureBytesWritten}`);
});
