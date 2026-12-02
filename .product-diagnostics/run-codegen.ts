/** Fresh code-generation diagnostics only. Never executes a measured operation. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { actualArtifact, cargoRows, object, sameText, sha, textSection } from "./contract.ts";
import type { Source } from "./contract.ts";
import { cleanEnv, context, image, retainElf, save, sourceProof } from "./common.ts";
const directory = dirname(fileURLToPath(import.meta.url));
const [lane, rootArg, outArg, ...extra] = process.argv.slice(2);
assert(lane && rootArg && outArg && extra.length === 0);
assert(["kernel", "ci-opt", "release"].includes(lane));
const root = realpathSync(rootArg),
  manifestBytes = readFileSync(join(directory, "codegen.json"));
const raw: unknown = JSON.parse(manifestBytes.toString());
object(raw);
assert.equal(raw.schema, 1);
assert(Array.isArray(raw.sources));
const sources = raw.sources as Array<Source & { role: string }>;
assert.deepEqual(
  sources.map((source) => source.source),
  [
    "609a688ae09c01a52a3c2ffa22c2acef742691d1",
    "6bdd22205c97beefb67f222be5b75b6b481151d6",
    "a52e92e8e80b8758015532a0de7ee2037ae6ebba",
  ],
);
const selected = lane === "kernel" ? sources.slice(1) : [sources[0]!, sources[2]!];
const profile = lane === "release" ? "release" : "ci-opt",
  test = lane === "kernel";
const env = cleanEnv({ CARGO_BUILD_JOBS: "16" });
const { out, run, runRaw } = context(outArg, root, env);
save(join(out, "manifest.json"), raw);
const rust = await run("rust-version", "rustc", ["--version", "--verbose"], 10_000);
assert(rust.stdout.startsWith("rustc 1.100.0 "));
const rustcPath = (
  await run("effective-rustc", "rustup", ["which", "--toolchain", "1.100.0", "rustc"], 10_000)
).stdout.trim();
save(join(out, "effective-rustc.json"), image(realpathSync(rustcPath)));
for (const tool of ["objdump", "readelf", "nm"])
  await run(`${tool}-version`, tool, ["--version"], 10_000);
const ordinary = [];
for (const source of selected) {
  const checkout = join(root, source.role);
  sourceProof(checkout, source, join(out, source.role), true);
  // Normal builds always use an initially absent isolated target. Only the
  // explicitly labeled symbolized relink may reuse that target afterwards.
  const target = join(root, `codegen-target-${lane}-${source.role}`);
  assert(!existsSync(target));
  mkdirSync(target);
  env.CARGO_TARGET_DIR = target;
  const args = test
    ? [
        "test",
        "--locked",
        "--profile",
        profile,
        "-p",
        "vize",
        "--lib",
        "--no-run",
        "--message-format=json-render-diagnostics",
      ]
    : profile === "release"
      ? [
          "build",
          "--locked",
          "--release",
          "-p",
          "vize",
          "--bin",
          "vize",
          "--message-format=json-render-diagnostics",
        ]
      : [
          "build",
          "--locked",
          "--profile",
          "ci-opt",
          "-p",
          "vize",
          "--message-format=json-render-diagnostics",
          "--config",
          'profile.ci-opt.inherits="release"',
          "--config",
          'profile.ci-opt.lto="thin"',
          "--config",
          "profile.ci-opt.codegen-units=16",
          "--config",
          'profile.ci-opt.package.vize.strip="symbols"',
        ];
  // The prior release custody used -vv. Keep it in both ordinary and auxiliary recipes.
  if (profile === "release") args.splice(args.indexOf("-p"), 0, "-vv");
  const built = await run(`${source.role}-normal-build`, "cargo", args, 18 * 60_000, checkout);
  // Cargo-vv release stdout has source-known script text: the frozen strict
  // classifier is invoked separately below; no unknown line may disappear.
  const parser =
    profile === "release" ? await import("../.qualification/release-cargo-output.ts") : null;
  const rows = parser ? parser.parseCargoBuildOutput(built.stdout).rows : cargoRows(built.stdout);
  if (parser)
    save(
      join(out, `${source.role}-release-classification.json`),
      parser.parseCargoBuildOutput(built.stdout),
    );
  const artifact = actualArtifact(rows, "vize", test, profile, ["default", "glyph", "maestro"]);
  const normal = retainElf(artifact.executable, join(out, "elf", `${source.role}-normal`), target);
  // Capture the complete actual ordinary ELF BEFORE changing any recipe.
  save(join(out, `${source.role}-ordinary-custody.json`), {
    source: source.source,
    profile,
    args,
    artifact,
    normal,
  });
  // Ordinary diagnostics survive any later ordinary/auxiliary build, text
  // equivalence, or deadline refusal. No auxiliary symbol names are used here.
  await runRaw(
    `${source.role}-ordinary-sections`,
    "readelf",
    ["-aW", normal.retained.path],
    60_000,
  );
  await runRaw(
    `${source.role}-ordinary-assembly`,
    "objdump",
    ["-drw", normal.retained.path],
    90_000,
  );
  assert.equal(image(normal.retained.path).sha256, normal.retained.sha256);
  ordinary.push({ source, checkout, target, args, artifact, normal });
  sourceProof(checkout, source, join(out, source.role), false);
}
const records = [];
for (const entry of ordinary) {
  const { source, checkout, target, args, artifact, normal } = entry;
  env.CARGO_TARGET_DIR = target;
  const parser =
    profile === "release" ? await import("../.qualification/release-cargo-output.ts") : null;
  const config = `profile.${profile}.package.vize.strip="none"`;
  const auxiliaryArgs = args.includes('profile.ci-opt.package.vize.strip="symbols"')
    ? args.map((arg) => (arg === 'profile.ci-opt.package.vize.strip="symbols"' ? config : arg))
    : [...args, "--config", config];
  const auxiliary = await run(
    `${source.role}-symbolized-build`,
    "cargo",
    auxiliaryArgs,
    18 * 60_000,
    checkout,
  );
  const auxRows = parser
    ? parser.parseCargoBuildOutput(auxiliary.stdout).rows
    : cargoRows(auxiliary.stdout);
  const auxArtifact = actualArtifact(auxRows, "vize", test, profile, [
    "default",
    "glyph",
    "maestro",
  ]);
  const symbolized = retainElf(
    auxArtifact.executable,
    join(out, "elf", `${source.role}-symbolized`),
    target,
  );
  const ordinaryBytes = readFileSync(normal.retained.path),
    symbolizedBytes = readFileSync(symbolized.retained.path);
  // Fail closed before symbol names can annotate ordinary generated code.
  sameText(ordinaryBytes, symbolizedBytes);
  const text = textSection(ordinaryBytes);
  save(join(out, `${source.role}-text-equivalence.json`), {
    address: text.address.toString(),
    bytes: text.bytes.length,
    sha256: sha(text.bytes),
    normal: normal.retained,
    symbolized: symbolized.retained,
    equivalence: "exact .text bytes and virtual address",
  });
  await runRaw(
    `${source.role}-symbolized-sections`,
    "readelf",
    ["-aW", symbolized.retained.path],
    60_000,
  );
  await runRaw(
    `${source.role}-symbolized-assembly`,
    "objdump",
    ["-drwC", symbolized.retained.path],
    90_000,
  );
  await runRaw(
    `${source.role}-symbolized-symbols`,
    "nm",
    ["-aS", "--demangle", "--size-sort", symbolized.retained.path],
    60_000,
  );
  assert.equal(image(normal.retained.path).sha256, normal.retained.sha256);
  assert.equal(image(symbolized.retained.path).sha256, symbolized.retained.sha256);
  records.push({
    source: source.source,
    profile,
    normal,
    symbolized,
    artifact,
    auxArtifact,
    args,
    auxiliaryArgs,
  });
  sourceProof(checkout, source, join(out, source.role), false);
}
save(join(out, "receipt.json"), {
  status: "COLLECTED",
  lane,
  manifestSha256: sha(manifestBytes),
  records,
  scope:
    "fresh diagnostic codegen only; cannot reconstruct measured ELFs, execute timing, clear historical regressions or qualify size/performance",
});
