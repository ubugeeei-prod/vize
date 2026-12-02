/** Offline preparation only. Importing this module generates no seeds or files.
 * No CLI/version/build command is ever invoked. Default git inspection is read-only. */
import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync,
  realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

/** Structural composition types keep this helper portable; runtime functions
 * come from the exact hash-verified family module, never a duplicated analyzer. */
export interface VariantRegistration {
  variant: 'F4' | 'F5'; scheduleSeed: string; analysisSeed: string;
  binding: { baselineSourceSha: string; candidateSourceSha: string; driverSourceSha: string;
    baselineExecutableSha256: string; candidateExecutableSha256: string };
}
export interface GlobalRegistration {
  schema: 'formatter-triplet-arithmetic-family16-v2'; freezeManifestSha256: string; analysisModuleSha256: string;
  variants: readonly VariantRegistration[];
}

export const SOURCES = Object.freeze({
  base: Object.freeze({ sha: '609a688ae09c01a52a3c2ffa22c2acef742691d1', tree: 'f3acb5eab85933160eafb049f044261ac3e4e519' }),
  F4: Object.freeze({ sha: '71d4356244d8d5e1f09df790bc06c3e684c3ac5e', tree: '7c33d26f100746905a45d98ae62b3e9ca023a85d' }),
  F5: Object.freeze({ sha: '6b8c3c1f4b563abe6933e292deb413e222fdea80', tree: 'e63bc0e8e84584ace21e88bf216d8737ba01e79b' }),
});
export type ArtifactVariant = keyof typeof SOURCES;
const VARIANTS = ['base', 'F4', 'F5'] as const;
export const SOURCE_LOCKS = Object.freeze({
  'Cargo.lock': '422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941',
  'crates/vize_incremental/providers/graph/Cargo.lock': '0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282',
  'editors/zed/Cargo.lock': '8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726',
  'tests/formal/creusot/Cargo.lock': 'f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274',
});
export const KNOWN_FROZEN_HASHES = Object.freeze({
  familyModule: '8b7e5db21f3d8bf746f9449918311a24e2e47ef66ebbdac0ff2408afb817f36e',
  generator: '05b0e726cf92f18895fd044c5296072104576fc7ed2e430c5d48e296f1a3b1c8',
  observationHelper: '6425b85ef4d79af2b30d6798ca74ff2aea7f5bf835924b95dd297e876833e0cb',
  cacheHelper: '6b3e9fb300ca007ce2cfdea501882f067129f1e7c495db8e06fe4d3fe9a3a3c9',
  // Preserved native-v1 verifier SOURCE CONTRACT only. Never used to accept v2.
  nativeArtifactVerifier: '3a0c1bee6bd0e515b6dc696c1d81df61748b97de2c6b9c7289f67bfb000b48d4',
});
const REQUIRED_ROLES = ['familyModule', 'generator', 'observationHelper', 'cacheHelper',
  'nativeArtifactVerifier', 'transport', 'protocol', 'formatterBuilder', 'collector', 'registrationHelper'] as const;
const OPTIONAL_ROLES = ['orchestration', 'inputPreparation', 'measurementController'] as const;
type FrozenRole = typeof REQUIRED_ROLES[number] | typeof OPTIONAL_ROLES[number];
export type FrozenFiles = Record<typeof REQUIRED_ROLES[number], { path: string; sha256: string }>
  & Partial<Record<typeof OPTIONAL_ROLES[number], { path: string; sha256: string }>>;
export const BUILD_ARGS = Object.freeze(['build', '--locked', '--profile', 'ci-opt', '-p', 'vize',
  '--message-format=json-render-diagnostics', '--config', 'profile.ci-opt.inherits="release"',
  '--config', 'profile.ci-opt.lto="thin"', '--config', 'profile.ci-opt.codegen-units=16',
  '--config', 'profile.ci-opt.package.vize.strip="symbols"'] as const);
const RECEIPT_MANIFESTS = ['Cargo.toml', 'Cargo.lock', '.cargo/config.toml', '.cargo/config'] as const;
const ARTIFACT_FILES = ['vize', 'build.json', 'build.json.stdout.jsonl', 'build.json.stderr.txt'] as const;

export class PreparationError extends Error {}
function demand(ok: unknown, message: string): asserts ok { if (!ok) throw new PreparationError(message); }
function object(value: unknown, message: string): asserts value is Record<string, unknown> {
  demand(value !== null && typeof value === 'object' && !Array.isArray(value), message);
}
function keys(value: Record<string, unknown>, expected: readonly string[], message: string): void {
  demand(isDeepStrictEqual(Object.keys(value).sort(), [...expected].sort()), message);
}
const digest = (bytes: string | Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const isHash = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const isSource = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
export function hashFile(path: string): string {
  const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(64 * 1024), fd = openSync(path, 'r');
  try { for (;;) { const n = readSync(fd, buffer, 0, buffer.length, null); if (!n) break; hash.update(buffer.subarray(0, n)); } }
  finally { closeSync(fd); } return hash.digest('hex');
}
function evidence(path: string): { path: string; bytes: number; sha256: string } {
  const physical = realpathSync(path), info = statSync(physical); demand(info.isFile(), `not a regular file: ${path}`);
  return { path: physical, bytes: info.size, sha256: hashFile(physical) };
}
function jsonFile(path: string): Record<string, unknown> { const value: unknown = JSON.parse(readFileSync(path, 'utf8')); object(value, `object required: ${path}`); return value; }

export interface SourceInspection {
  sourceSha: string; treeSha: string; clean: boolean;
  sourceLocks?: Record<string, string>;
  manifests?: Record<string, string | null>;
}
/** Production read-only snapshot. Driver's historical locks are deliberately not constrained. */
export function inspectSource(root: string, role: ArtifactVariant | 'driver'): SourceInspection {
  const git = (args: string[]): string => { const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
    demand(run.status === 0 && !run.error && !run.signal, `git inspection failed: ${role}`); return run.stdout.trim(); };
  const snapshot: SourceInspection = { sourceSha: git(['rev-parse', 'HEAD']), treeSha: git(['rev-parse', 'HEAD^{tree}']),
    clean: git(['status', '--porcelain', '--untracked-files=all']) === '' };
  if (role !== 'driver') {
    snapshot.sourceLocks = Object.fromEntries(Object.keys(SOURCE_LOCKS).map(path => [path, hashFile(join(root, path))]));
    snapshot.manifests = Object.fromEntries(RECEIPT_MANIFESTS.map(path => [path, existsSync(join(root, path)) ? hashFile(join(root, path)) : null]));
  }
  return snapshot;
}
export interface FreezeInput {
  correctnessProtocolSha256: string;
  workloads: Record<'c2' | 'optional-observer', { definitionSha256: string; configContextSha256: string; sfcCount: 1000 }>;
}
export interface Options {
  driverSourceSha: string; driverRoot: string;
  artifactOwners: Record<ArtifactVariant, string>;
  sourceRoots: Record<ArtifactVariant, string>;
  frozenFiles: FrozenFiles;
  freezeManifest: FreezeInput;
  outputDirectory: string;
  /** External custody assertion; writing bytes alone cannot prove upload ordering. */
  neitherCandidateHasStarted: boolean;
}
export interface Family16API {
  POLICY: { schema: string; primaryEndpoints: number; aaEndpoints: number; strata: number; blocks: number; margin: number; aaDraws: number; familyAlpha: number; aaFamilyAlpha: number; degreesOfFreedom: number };
  createGlobalRegistration: (input: Omit<GlobalRegistration, 'schema'>) => GlobalRegistration;
  globalRegistrationBytes: (registration: GlobalRegistration) => string;
}
export interface Dependencies {
  /** Required and explicit. Tests inject deterministic hex; no default entropy call. */
  drawSeed: () => string;
  /** Test seam; production omits this and inspects the real source roots. */
  inspectSource?: (root: string, role: ArtifactVariant | 'driver') => SourceInspection;
  /** Optional composition seam; module file bytes are still checked first. */
  family16?: Family16API;
}

function verifyArtifact(owner: string, variant: ArtifactVariant, snapshot: SourceInspection, sourceRoot: string) {
  const manifest = jsonFile(join(owner, 'payload.json')), expected = SOURCES[variant], role = variant === 'base' ? 'base' : 'head';
  demand(manifest.schema === 'vize.normal-cli-qualification-payload' && manifest.version === 2, 'formatter payload v2 required; native v1 cannot be reblessed');
  demand(manifest.variant === variant && manifest.role === role, `wrong artifact role/variant: ${variant}`);
  demand(manifest.source === expected.sha && manifest.tree === expected.tree, `wrong artifact source/tree: ${variant}`);
  demand(isDeepStrictEqual(manifest.sourceLocks, SOURCE_LOCKS), `wrong payload source locks: ${variant}`);
  demand(snapshot.clean && snapshot.sourceSha === expected.sha && snapshot.treeSha === expected.tree, `wrong/dirty actual source tree: ${variant}`);
  demand(isDeepStrictEqual(snapshot.sourceLocks, SOURCE_LOCKS), `actual source locks changed: ${variant}`);
  demand(Array.isArray(manifest.files), 'payload file bindings required');
  const names = new Set<string>(), files: Record<string, ReturnType<typeof evidence>> = {};
  for (const entry of manifest.files) {
    object(entry, 'payload file binding required'); keys(entry, ['name', 'sha256', 'bytes'], 'unknown payload file binding');
    demand(typeof entry.name === 'string' && (ARTIFACT_FILES as readonly string[]).includes(entry.name) && !names.has(entry.name), 'unknown/duplicate payload file'); names.add(entry.name);
    const actual = evidence(join(owner, entry.name));
    demand(actual.sha256 === entry.sha256 && actual.bytes === entry.bytes, `artifact bytes changed: ${variant}/${entry.name}`); files[entry.name] = actual;
  }
  demand(isDeepStrictEqual([...names].sort(), [...ARTIFACT_FILES].sort()), 'incomplete payload file bindings');
  const receipt = jsonFile(join(owner, 'build.json'));
  demand(receipt.schemaVersion === 1 && receipt.role === role && receipt.sourceSha === expected.sha && receipt.treeSha === expected.tree, 'wrong original build receipt source/tree/role');
  demand(receipt.binarySha256 === files.vize!.sha256 && receipt.binaryBytes === files.vize!.bytes, 'wrong original executable binding');
  demand(receipt.targetStartedEmpty === true && receipt.allocation === false, 'fresh normal artifact required');
  object(receipt.manifests, 'original source manifest custody required'); keys(receipt.manifests, RECEIPT_MANIFESTS, 'complete original source manifest hashes required');
  demand(isDeepStrictEqual(receipt.manifests, snapshot.manifests), 'build receipt does not bind actual source manifests');
  demand(receipt.manifests['Cargo.lock'] === SOURCE_LOCKS['Cargo.lock'], 'original receipt root lock changed');
  object(receipt.cargoArtifact, 'original Cargo artifact required');
  demand(receipt.cargoArtifact.fresh === false && Array.isArray(receipt.cargoArtifact.features), 'fresh normal Cargo artifact required');
  const features: unknown[] = receipt.cargoArtifact.features;
  demand(features.every(x => typeof x === 'string') && new Set(features).size === features.length && !features.includes('profiling') && ['default', 'glyph', 'maestro'].every(x => features.includes(x)), 'wrong normal features');
  object(receipt.profile, 'normal profile required'); object(receipt.profile.artifact, 'normal optimized profile required');
  demand(receipt.profile.name === 'ci-opt' && receipt.profile.artifact.opt_level === '3' && receipt.profile.artifact.test === false && receipt.profile.artifact.debug_assertions === false, 'wrong normal profile');
  demand(typeof receipt.rustc === 'string' && receipt.rustc.startsWith('rustc 1.100.0 '), 'wrong compiler');
  object(receipt.cargo, 'original Cargo recipe required');
  demand(isDeepStrictEqual(receipt.cargo.args, [...BUILD_ARGS]) && typeof receipt.cargo.version === 'string', 'wrong normal compiler recipe');
  object(receipt.compilerEnvironment, 'compiler environment custody required');
  const recipe = { cargo: receipt.cargo, rustc: receipt.rustc, profile: receipt.profile, features, compilerEnvironment: receipt.compilerEnvironment };
  demand(isDeepStrictEqual(manifest.compilerRecipe, recipe), 'payload recipe differs from unchanged receipt');
  demand(manifest.buildReceiptBytes === files['build.json']!.bytes, 'wrong unchanged receipt byte count');
  return { variant, owner: realpathSync(owner), source: expected, sourceRoot, actualSourceInspection: snapshot,
    payload: evidence(join(owner, 'payload.json')), files, recipe, sourceLocks: manifest.sourceLocks };
}

function verifyFrozenFiles(files: FrozenFiles) {
  for (const role of REQUIRED_ROLES) demand(files[role] !== undefined, `missing frozen executed code: ${role}`);
  const result: Partial<Record<FrozenRole, ReturnType<typeof evidence>>> = {};
  for (const [role, binding] of Object.entries(files)) {
    demand((REQUIRED_ROLES as readonly string[]).includes(role) || (OPTIONAL_ROLES as readonly string[]).includes(role), `unknown frozen code role: ${role}`);
    demand(binding && isAbsolute(binding.path) && isHash(binding.sha256), `invalid frozen file binding: ${role}`);
    const known = KNOWN_FROZEN_HASHES[role as keyof typeof KNOWN_FROZEN_HASHES];
    if (known) demand(binding.sha256 === known, `unreviewed known source hash: ${role}`);
    const actual = evidence(binding.path); demand(actual.sha256 === binding.sha256, `frozen file changed: ${role}`);
    result[role as FrozenRole] = actual;
  }
  demand(result.registrationHelper!.path === realpathSync(fileURLToPath(import.meta.url)), 'registrationHelper must bind this executed module');
  return result;
}
function verifyFreezeInput(input: FreezeInput): void {
  demand(isHash(input.correctnessProtocolSha256), 'frozen correctness protocol hash required');
  object(input.workloads, 'two original workload definitions required'); keys(input.workloads, ['c2', 'optional-observer'], 'exact original workloads required');
  for (const value of Object.values(input.workloads)) demand(value.sfcCount === 1000 && isHash(value.definitionSha256) && isHash(value.configContextSha256), 'wrong immutable1000-SFC workload/config binding');
}
function validateFamilyAPI(api: Family16API): void {
  demand(api.POLICY.schema === 'formatter-triplet-arithmetic-family16-v2' && api.POLICY.primaryEndpoints === 16 && api.POLICY.aaEndpoints === 16 && api.POLICY.strata === 24 && api.POLICY.blocks === 6 && api.POLICY.margin === 0 && api.POLICY.aaDraws === 99999 && api.POLICY.familyAlpha === .05 && api.POLICY.aaFamilyAlpha === .05 && api.POLICY.degreesOfFreedom === 23, 'wrong frozen family16 policy');
  demand(typeof api.createGlobalRegistration === 'function' && typeof api.globalRegistrationBytes === 'function', 'frozen family16 functions required');
}
export interface PreparedRegistration {
  registration: GlobalRegistration;
  registrationSha256: string;
  manifestSha256: string;
  directory: string;
  /** Prospective registration only; deliberately contains no qualified verdict. */
  manifest: Record<string, unknown>;
}
/** Explicit future opt-in only. Creating/importing the helper never calls it. */
export function makeOsSeedSource(): () => string { return () => randomBytes(32).toString('hex'); }

export async function prepareRegistration(options: Options, dependencies: Dependencies): Promise<PreparedRegistration> {
  demand(options.neitherCandidateHasStarted === true, 'registration must precede either candidate');
  demand(typeof dependencies.drawSeed === 'function', 'explicit seed source required');
  demand(isAbsolute(options.outputDirectory) && !existsSync(options.outputDirectory), 'fresh absolute registration owner required; refuse overwrite');
  demand(isSource(options.driverSourceSha) && isAbsolute(options.driverRoot), 'exact actual driver source/root required');
  demand(existsSync(dirname(options.outputDirectory)) && statSync(dirname(options.outputDirectory)).isDirectory(), 'registration parent must already exist');
  const physicalOutput = join(realpathSync(dirname(options.outputDirectory)), basename(options.outputDirectory));
  for (const root of [options.driverRoot, ...Object.values(options.sourceRoots), ...Object.values(options.artifactOwners)]) {
    demand(isAbsolute(root), 'absolute source/driver/artifact roots required');
    const distance = relative(existsSync(root) ? realpathSync(root) : resolve(root), physicalOutput);
    demand(isAbsolute(distance) || distance === '..' || distance.startsWith(`..${sep}`), 'registration output must stay outside source/driver/artifact owners');
  }
  verifyFreezeInput(options.freezeManifest);
  const inspect = dependencies.inspectSource ?? inspectSource;
  const frozenFiles = verifyFrozenFiles(options.frozenFiles);
  const driver = inspect(options.driverRoot, 'driver');
  demand(driver.clean && driver.sourceSha === options.driverSourceSha && isSource(driver.treeSha), 'wrong/dirty actual driver source');
  const artifacts = VARIANTS.map(variant => {
    demand(isAbsolute(options.sourceRoots[variant]) && isAbsolute(options.artifactOwners[variant]), 'absolute source/artifact owners required');
    return verifyArtifact(options.artifactOwners[variant], variant, inspect(options.sourceRoots[variant], variant), options.sourceRoots[variant]);
  });
  for (const artifact of artifacts.slice(1)) demand(isDeepStrictEqual(artifact.recipe, artifacts[0]!.recipe), 'compiler/profile/features/environment differ across source roles');
  const imported: unknown = dependencies.family16 ?? await import(pathToFileURL(frozenFiles.familyModule!.path).href);
  object(imported, 'family16 module required');
  const api = imported as unknown as Family16API; validateFamilyAPI(api);
  const manifest: Record<string, unknown> = {
    schema: 'vize.formatter-registration-preparation', version: 1,
    purpose: 'prospective family16 registration only; not a correctness/performance qualification verdict',
    policy: api.POLICY, pipeline: { driver, sources: SOURCES },
    sourceLocks: SOURCE_LOCKS, frozenFiles, artifacts,
    correctnessAndWorkloadProtocol: options.freezeManifest,
    workloadGeneratorSha256: KNOWN_FROZEN_HASHES.generator,
    custody: 'caller uploads this artifact with trusted custody before either B; host calibration plans freeze separately before own B',
  };
  const manifestBytes = JSON.stringify(manifest, null, 2) + '\n', manifestSha256 = digest(manifestBytes);
  // No automatic retries: duplicate/invalid lotteries reject the attempted
  // registration, rather than selecting replacement seeds until acceptable.
  const seeds: string[] = [];
  for (let i = 0; i < 4; i++) { const seed = dependencies.drawSeed(); demand(isHash(seed), 'invalid lottery seed'); demand(!seeds.includes(seed), 'duplicate independent lottery seed'); seeds.push(seed); }
  const variants: VariantRegistration[] = (['F4', 'F5'] as const).map((variant, index) => ({ variant,
    scheduleSeed: seeds[index * 2]!, analysisSeed: seeds[index * 2 + 1]!, binding: {
      baselineSourceSha: SOURCES.base.sha, candidateSourceSha: SOURCES[variant].sha,
      driverSourceSha: driver.sourceSha, baselineExecutableSha256: artifacts[0]!.files.vize!.sha256,
      candidateExecutableSha256: artifacts[index + 1]!.files.vize!.sha256,
    } }));
  const registration = api.createGlobalRegistration({ analysisModuleSha256: KNOWN_FROZEN_HASHES.familyModule, freezeManifestSha256: manifestSha256, variants });
  const registrationBytes = api.globalRegistrationBytes(registration), registrationSha256 = digest(registrationBytes);
  // Recheck the entire verified snapshot before writing; changed source or byte
  // evidence cannot be silently registered while the seed source runs.
  demand(isDeepStrictEqual(verifyFrozenFiles(options.frozenFiles), frozenFiles), 'frozen code changed during preparation');
  demand(isDeepStrictEqual(inspect(options.driverRoot, 'driver'), driver), 'driver changed during preparation');
  for (const [index, variant] of VARIANTS.entries()) demand(isDeepStrictEqual(verifyArtifact(options.artifactOwners[variant], variant, inspect(options.sourceRoots[variant], variant), options.sourceRoots[variant]), artifacts[index]), 'source/artifact changed during preparation');
  // Atomic directory creation refuses an existing owner. A write failure leaves
  // partial evidence, never a success verdict; caller must preserve/report HOLD.
  mkdirSync(options.outputDirectory, { mode: 0o755 });
  writeFileSync(join(options.outputDirectory, 'manifest.json'), manifestBytes, { flag: 'wx', mode: 0o444 });
  writeFileSync(join(options.outputDirectory, 'registration.json'), registrationBytes, { flag: 'wx', mode: 0o444 });
  writeFileSync(join(options.outputDirectory, 'SHA256SUMS'), `${manifestSha256}  manifest.json\n${registrationSha256}  registration.json\n`, { flag: 'wx', mode: 0o444 });
  chmodSync(options.outputDirectory, 0o555);
  return { registration, registrationSha256, manifestSha256, manifest, directory: realpathSync(options.outputDirectory) };
}
