import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { actualArtifact, cargoRows, oneLaw, parseFx4, realPackets, sha } from "./contract.ts";
import {
  cleanEnv,
  context,
  image,
  requiredBackend,
  retainElf,
  save,
  sourceProof,
} from "./common.ts";
const directory = dirname(fileURLToPath(import.meta.url));
const [sourceArg, outArg, ...extra] = process.argv.slice(2);
assert(sourceArg && outArg && extra.length === 0);
const source = realpathSync(sourceArg),
  manifestBytes = readFileSync(join(directory, "fx4.json")),
  manifest = parseFx4(JSON.parse(manifestBytes.toString()));
const targetRoot = join(source, "target");
assert(!existsSync(targetRoot));
mkdirSync(targetRoot);
const env = cleanEnv({
  CARGO_BUILD_JOBS: "2",
  CARGO_TARGET_DIR: targetRoot,
  VIZE_TEST_REQUIRE_TSGO: "1",
  INSTA_UPDATE: "no",
});
const { out, run } = context(outArg, source, env);
save(join(out, "manifest.json"), manifest);
sourceProof(source, manifest, out, true);
const backend = requiredBackend(
  join(source, "node_modules/@typescript/typescript-linux-x64/lib/tsc"),
  manifest.runtime.sha256,
);
env.CORSA_PATH = backend;
env.VIZE_TEST_TSGO_PATH = backend;
const runtime = retainElf(backend, join(out, "elf/corsa-7.0.2"));
assert.equal(
  (await run("backend-version", backend, ["--version"], 10_000)).stdout.trim(),
  manifest.runtime.version,
);
const rust = await run("rust-version", "rustc", ["--version", "--verbose"], 10_000);
assert(rust.stdout.startsWith("rustc 1.100.0 "));
const result = [];
for (const [index, target] of manifest.targets.entries()) {
  const label = `target-${index}`;
  const built = await run(
    `${label}-build`,
    "cargo",
    [
      "test",
      "--locked",
      "--profile",
      "ci",
      "-p",
      target.package,
      ...target.selector,
      "--no-run",
      "--message-format=json-render-diagnostics",
    ],
    18 * 60_000,
  );
  const artifact = actualArtifact(
    cargoRows(built.stdout),
    target.target,
    true,
    "ci",
    target.requiredFeatures,
  );
  const elf = retainElf(
    artifact.executable,
    join(out, `elf/${target.package}-${target.target}`),
    join(source, "target"),
  );
  const listed = (await run(`${label}-list`, elf.retained.path, ["--list"], 30_000)).stdout.split(
    /\r?\n/u,
  );
  for (const law of target.laws)
    assert.equal(listed.filter((line) => line === `${law.name}: test`).length, 1);
  const laws = [];
  for (const [lawIndex, law] of target.laws.entries()) {
    const current = await run(
      `${label}-law-${String(lawIndex).padStart(2, "0")}`,
      elf.retained.path,
      [
        law.name,
        "--exact",
        ...(law.ignored ? ["--ignored"] : []),
        "--nocapture",
        "--test-threads=1",
      ],
      90_000,
    );
    oneLaw(current.stdout, law.name);
    if (law.realPackets) realPackets(current.stderr);
    laws.push({
      name: law.name,
      ignoredExplicitlySelected: law.ignored,
      realPositivePackets: law.realPackets ? 9 : null,
      realNegativePackets: law.realPackets
        ? {
            count: 18,
            authority: "final source-bound actual law assertion, each empty array checked",
          }
        : null,
    });
  }
  assert.equal(image(elf.retained.path).sha256, elf.retained.sha256);
  assert.equal(image(elf.original).sha256, elf.retained.sha256);
  result.push({ package: target.package, artifact, elf, laws });
}
assert.equal(
  result.reduce((count, target) => count + target.laws.length, 0),
  34,
);
sourceProof(source, manifest, out, false);
assert.equal(image(backend).sha256, manifest.runtime.sha256);
save(join(out, "receipt.json"), {
  status: "PASS",
  scope:
    "actual focused source/whole-action correctness only; all historical performance and size holds remain",
  source: manifest.source,
  tree: manifest.tree,
  manifestSha256: sha(manifestBytes),
  runtime,
  targets: result,
  lawCount: 34,
});
