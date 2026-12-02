/** Preparation only: three immutable causal sources, no measurement in this job. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildPrPerformanceBinary } from "../tools/benchmarks/scripts/pr-performance-build.ts";
import {
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

const sources = {
  base: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
  F4: "71d4356244d8d5e1f09df790bc06c3e684c3ac5e",
  F5: "6b8c3c1f4b563abe6933e292deb413e222fdea80",
} as const;
const locks = {
  "Cargo.lock": "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941",
  "crates/vize_incremental/providers/graph/Cargo.lock":
    "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
  "editors/zed/Cargo.lock": "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726",
  "tests/formal/creusot/Cargo.lock":
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
} as const;
const [variant, sourceRoot, output] = process.argv.slice(2);
assert(variant === "base" || variant === "F4" || variant === "F5");
assert(sourceRoot && output && process.env.RUNNER_TEMP);
assert(!existsSync(output), "fresh formatter artifact owner required");
assert.equal(
  execFileSync("git", ["rev-parse", "HEAD"], { cwd: sourceRoot, encoding: "utf8" }).trim(),
  sources[variant],
  "refuse an unreviewed source before compilation",
);
for (const [path, hash] of Object.entries(locks))
  assert.equal(sha256(join(sourceRoot, path)), hash);
mkdirSync(output, { recursive: true });
const binary = join(resolve(output), "vize"),
  receipt = join(resolve(output), "build.json");
const build = buildPrPerformanceBinary({
  sourceRoot,
  targetDir: join(process.env.RUNNER_TEMP, `formatter-${variant}-target`),
  binary,
  receipt,
  role: variant === "base" ? "base" : "head",
});
assert.equal(build.sourceSha, sources[variant]);
assert(build.rustc.startsWith("rustc 1.100.0 "));
for (const [path, hash] of Object.entries(locks))
  assert.equal(sha256(join(sourceRoot, path)), hash);
writeJson(join(output, "payload.json"), {
  schema: "vize.normal-cli-qualification-payload",
  version: 2,
  variant,
  role: build.role,
  source: build.sourceSha,
  tree: build.treeSha,
  sourceLocks: locks,
  buildReceiptBytes: statSync(receipt).size,
  files: [binary, receipt, receipt + ".stdout.jsonl", receipt + ".stderr.txt"].map((file) => ({
    name: file.slice(resolve(output).length + 1),
    sha256: sha256(file),
    bytes: statSync(file).size,
  })),
  compilerRecipe: {
    cargo: build.cargo,
    rustc: build.rustc,
    profile: build.profile,
    features: build.cargoArtifact.features,
    compilerEnvironment: build.compilerEnvironment,
  },
  purpose:
    "normal prebuilt causal sources; no compilation or dependency installation in measurement jobs",
});
