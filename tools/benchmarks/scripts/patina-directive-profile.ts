/** Source-specific constructor admission; no timing or instruction acceptance. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { requiredEnv, sha256, writeJson } from "./patina-profile-support.ts";
import { assertFreshTarget, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";
import { COMPACT_UNITS, constructorAdmission } from "./patina-directive-admission.ts";

const BASE = "5f4b7aa078c90d67894e89230e1e76d32e932817";
const HEAD = "2320cefadd3c61a8a48efc8f55f63fe10bc89aff";
const PRODUCT_PATH = "crates/vize_patina/src/markup/batch.rs";
const COMPACT_PATH = "crates/vize_patina/src/markup/batch/directive_indices.rs";
const COMPACT_TEST_PATH = "crates/vize_patina/src/markup/batch/directive_indices/tests.rs";

const root = requiredEnv("GITHUB_WORKSPACE");
const out = join(root, "patina-directive-performance");
const admissionOnly = process.argv.includes("--admission-only");
assert(admissionOnly, "this source-specific driver admits artifacts only; full performance requires a separately reviewed protocol");
const phase = process.argv.includes("--preflight-only") ? "preflight" : "measurement";
const jobStartedSeconds = Number(requiredEnv("VIZE_QUALIFICATION_STARTED_SECONDS"));
assert(Number.isSafeInteger(jobStartedSeconds) && jobStartedSeconds > 0);
const deadlineAtMs = jobStartedSeconds * 1000 + 31 * 60 * 1000;
mkdirSync(out, { recursive: true });
const receipt = {
  driver: requiredEnv("GITHUB_SHA"),
  base: BASE, head: HEAD,
  commands: [] as CommandEvidence[],
  source: {} as Record<string, unknown>,


  profile: "release; workspace fat LTO / one codegen unit; cfg(test)=false normal benchmark libraries",
  performanceVerdict: "NONE: allocation/layout/source artifacts only; no wall/Ir/RSS/copy-elision acceptance",
  rssMethod: "original harness process-wide peak growth; S2 executes after JSX in each process, so these are process-scoped diagnostics rather than independent per-case peaks",
  buildEnvironment: { rustflags: process.env.RUSTFLAGS ?? null, encodedRustflags: process.env.CARGO_ENCODED_RUSTFLAGS ?? null, rustcWrapper: process.env.RUSTC_WRAPPER ?? null },
  sourceDateEpoch: "",
  budget: { jobStartedSeconds, deadlineAtMs, workMinutes: 31, originalJobMinutes: 40, reservedCleanupAndArtifactMinutes: 9 },
  scope: "Constructor admission only. No wall/Ir/RSS/copy acceptance or full Clippy/merge credit.",
};
const save = (): void => writeJson(join(out, phase === "preflight" ? "preflight-receipt.json" : "receipt.json"), receipt, true);
const recordCommand = (row: CommandEvidence): void => { receipt.commands.push(row); save(); };
function command(label: string, argv: string[], cwd: string, env = process.env, capture?: (record: CommandEvidence) => void): { stdout: string; stderr: string; status: number | null } {
  return retainedCommand(out, label, argv, { cwd, env, deadlineAtMs }, recordCommand, capture);
}
let metadataCommand = 0;
function checked(argv: readonly string[], options: { cwd?: string } = {}): string {
  const child = command(`${phase}-metadata-${metadataCommand++}`, [...argv], options.cwd ?? process.cwd());
  assert.equal(child.status, 0, child.stdout.slice(-8000) + child.stderr.slice(-8000));
  return child.stdout;
}
receipt.sourceDateEpoch = checked(["git", "show", "-s", "--format=%ct", "HEAD"], { cwd: join(root, "base") }).trim();
function git(args: string[]): string { return checked(["git", ...args], { cwd: join(root, "head") }); }
assert.equal(git(["rev-parse", "HEAD"]).trim(), HEAD);
assert.equal(checked(["git", "rev-parse", "HEAD"], { cwd: join(root, "base") }).trim(), BASE);
assert.equal(git(["rev-parse", `${BASE}^{tree}`]).trim(), "b49c29308788dc9408799d7fb5bca8a82a94cf2c");
assert.equal(git(["rev-parse", `${HEAD}^{tree}`]).trim(), "a153ed478d77c3200e7ea0f364921a4686a84b6d");
git(["merge-base", "--is-ancestor", BASE, HEAD]);
const changed = git(["diff", "--no-renames", "--name-only", BASE, HEAD]).trim().split("\n");
assert.deepEqual(changed, [PRODUCT_PATH, COMPACT_PATH, COMPACT_TEST_PATH]);
const baselineSource = git(["show", `${BASE}:${PRODUCT_PATH}`]);
const candidateSource = git(["show", `${HEAD}:${PRODUCT_PATH}`]);
assert.equal(sha256(baselineSource), "e2f09dd9ea2e42b58fcd522d8ee125e15792cfc09bdca73fedb48c46cbcdd2be");
assert.equal(sha256(candidateSource), "7127f594abd34b28152358dbc834df4e6c7034de710d8d4a09409526067dbc02");
const compactPins = [
  { path: COMPACT_PATH, sha256: "fd82f23fd0d7bce51c3795293956965b0f478e8f41ff1b4e7309c2b63de725f5" },
  { path: COMPACT_TEST_PATH, sha256: "5fe62925eaea18e2ba27834a3e44adc47e38d1aed0db116c648b0d0c7b06961f" },
];
for (const pin of compactPins) {
  const absent = command(`${phase}-absent-${basename(pin.path)}`, ["git", "cat-file", "-e", `${BASE}:${pin.path}`], join(root, "head"));
  assert.equal(absent.status, 128);
  assert.equal(sha256(git(["show", `${HEAD}:${pin.path}`])), pin.sha256);
}
const compactTests = git(["show", `${HEAD}:${COMPACT_TEST_PATH}`]);
const compactNames = [...compactTests.matchAll(/^#\[test\]\nfn ([a-z_]+)\(/gmu)].map((match) => `markup::batch::directive_indices::tests::${match[1]}`);
assert.deepEqual(compactNames, COMPACT_UNITS); assert.equal(compactNames.length, 5); assert.doesNotMatch(compactTests, /#\[ignore/u);
const entries = (revision: string): { path: string; blob: string }[] => git(["ls-tree", "-r", "-z", revision]).split("\0").filter(Boolean).map((entry) => {
  const split = entry.indexOf("\t"); assert(split > 0);
  const blob = entry.slice(0, split).split(" ")[2]; assert(blob);
  return { path: entry.slice(split + 1), blob };
});
const isLock = (path: string): boolean => /^(Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/.test(basename(path));
const a = entries(BASE), b = entries(HEAD);
const locks = b.filter((entry) => isLock(entry.path)), manifests = b.filter((entry) => basename(entry.path) === "Cargo.toml");
assert.equal(locks.length, 49); assert.equal(manifests.length, 77);
assert.deepEqual(a.filter((entry) => isLock(entry.path)), locks);
assert.deepEqual(a.filter((entry) => basename(entry.path) === "Cargo.toml"), manifests);
const commonPaths = ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", "crates/vize_patina/benches/davinci_markup.rs", "tools/benchmarks/crates/davinci_harness/src/stage.rs", "tools/benchmarks/crates/davinci_harness/src/lib.rs", "tools/benchmarks/crates/davinci_harness/src/instruction.rs", "tools/benchmarks/crates/davinci_harness/src/alloc.rs", "tools/benchmarks/crates/davinci_harness/src/report.rs", "docs/davinci/plan/budgets.toml", "tools/commands/davinci/bench-compare.rs", "tools/benchmarks/scripts/instruction-counts-lib.mjs"];
const common = commonPaths.map((path) => {
  const before = git(["show", `${BASE}:${path}`]), after = git(["show", `${HEAD}:${path}`]);
  assert.equal(before, after, `measurement source changed: ${path}`);
  return { path, sha256: sha256(after) };
});
const controlPins = [
  {
    "path": "crates/vize_patina/src/linter/engine/sfc/facade/tests/callback_order.rs",
    "sha256": "2bda58c9e3a9a2f8e6b86e3b0535d0595fc21458ba519000ae19c5f71bbfbcc1"
  },
  {
    "path": "crates/vize_patina/src/markup/rule/tests.rs",
    "sha256": "955d2b92f69ce0e35cd8d5f34bbee2ec29b93895ac3a5c52c038d0b4aa2bf5e0"
  },
  {
    "path": "crates/vize_patina/src/linter/engine/sfc/facade/tests/text_order.rs",
    "sha256": "c43ae50c8b13352839ef6d45726fcf321789b2617f31f535b20a36a0135a8c7c"
  },
  {
    "path": "crates/vize_patina/tests/main.rs",
    "sha256": "4927b0717c0e62152175944008ad8405b03a20512a8f562fe0ddf3f4309e739e"
  },
  {
    "path": "crates/vize_patina/tests/deprecation_report_spans.rs",
    "sha256": "73e0c4daf31203e7643b8307d98b220c4362e74c8d4dfd1272da70765985a6bb"
  },
  {
    "path": "crates/vize_patina/tests/attribute_order_spreads.rs",
    "sha256": "328ed516d112efb9f59306f0205e1814807701cada4d0c85cb26c3822cdf0f8c"
  },
  {
    "path": "crates/vize_patina/tests/fixtures/deprecation-report-spans/cases.json",
    "sha256": "26920f16be90a6ef77b5b355475bd1e1e3af421e5ab5d54b6ab5d5c6d6f0648d"
  },
  {
    "path": "tests/_fixtures/differential/linter/attribute-order-spreads/cases.json",
    "sha256": "a506b97b8af20c5aece0a2462222347783b928eb525c19bbd06942d03a77ce0e"
  },
  {
    "path": "tests/_fixtures/differential/linter/attribute-order-spreads/original-matrix-observations.json",
    "sha256": "b7a58061590c58872c695aea0323960c0bc9b5997cb38c34ac4cb42eef06d951"
  },
  {
    "path": "rust-toolchain.toml",
    "sha256": "5c4f5d5814e976d73b393237363dee5bd8c422e901b7a3dcd4c2cffef42049d7"
  }
] as const;
for (const pin of controlPins) {
  for (const revision of [BASE, HEAD]) assert.equal(sha256(git(["show", `${revision}:${pin.path}`])), pin.sha256, `control source changed: ${pin.path}`);
}
const budgets = git(["show", `${HEAD}:docs/davinci/plan/budgets.toml`]);
for (const [id, ceiling] of [["patina_jsx_markup_one_root", 0], ["patina_s2_markup_one_root", 7]] as const) {
  const row = budgets.split("\n").find((line) => line.startsWith(id + " = ")); assert(row);
  assert.match(row, new RegExp(`allocs = ${ceiling}(?:,| )`, "u"));
}
const baseTests = baselineSource.slice(baselineSource.indexOf("#[cfg(test)]"));
const headTests = candidateSource.slice(candidateSource.indexOf("#[cfg(test)]"));
assert.notEqual(baseTests, baselineSource); assert.equal(headTests, baseTests);
const manifest = git(["show", `${HEAD}:Cargo.toml`]);
assert.match(manifest, /\[profile\.release\][\s\S]*?lto = "fat"\ncodegen-units = 1/);
assert.doesNotMatch(manifest, /\[profile\.bench\]/);
assert.deepEqual(Object.keys(process.env).filter((key) => /^CARGO_PROFILE_(RELEASE|BENCH)_/.test(key)), [], "environment profile overrides would escape the shipping profile");
assert.match(git(["show", `${HEAD}:tools/benchmarks/crates/davinci_harness/src/lib.rs`]), /SAMPLE_SIZE: usize = 60/);
receipt.source = { baseTree: git(["rev-parse", `${BASE}^{tree}`]).trim(), headTree: git(["rev-parse", `${HEAD}^{tree}`]).trim(), changed, common, controlPins, compactPins, compactControls: compactNames, originalBatchTestsSha256: sha256(baseTests), locks, manifests };
const productPatch = join(out, "product.patch");
writeFileSync(productPatch, git(["diff", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--diff-algorithm=myers", BASE, HEAD]));
assert.equal(sha256(readFileSync(productPatch)), "c89be383f3a66a7b55f842e691ea17579252eeaaea01d2d0e365f8a007ef67d3");
const inverse = join(out, `${phase}-inverse.index`), inverseEnv = { ...process.env, GIT_INDEX_FILE: inverse };
assertFreshTarget(inverse);
assert.equal(command(`${phase}-inverse-read`, ["git", "read-tree", HEAD], join(root, "head"), inverseEnv).status, 0);
assert.equal(command(`${phase}-inverse-apply`, ["git", "apply", "--cached", "--reverse", "--binary", productPatch], join(root, "head"), inverseEnv).status, 0);
const recovered = command(`${phase}-inverse-tree`, ["git", "write-tree"], join(root, "head"), inverseEnv); assert.equal(recovered.status, 0); assert.equal(recovered.stdout.trim(), receipt.source.baseTree);
Object.assign(receipt.source, { canonicalPatchSha256: sha256(readFileSync(productPatch)), inverseRecovered: recovered.stdout.trim(), inverseIndexSha256: sha256(readFileSync(inverse)) });
save();
if (phase === "preflight") process.exit(0);
await constructorAdmission(root, out, BASE, HEAD, deadlineAtMs, receipt.sourceDateEpoch);
