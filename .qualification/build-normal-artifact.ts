/** Preparation only: normal immutable CLI; measurement jobs never compile. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildPrPerformanceBinary } from "../tools/benchmarks/scripts/pr-performance-build.ts";
import {
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

const [sourceRoot, expectedSource, role, output] = process.argv.slice(2);
assert(sourceRoot && expectedSource && role && output, "source/sha/role/payload required");
assert.match(expectedSource, /^[a-f0-9]{40}$/u);
assert(role === "base" || role === "head");
assert(!existsSync(output), "immutable fresh payload owner required");
assert(process.env.RUNNER_TEMP, "hosted preparation owner required");
mkdirSync(output, { recursive: true });
const binary = join(resolve(output), "vize");
const receipt = join(resolve(output), "build.json");
const build = buildPrPerformanceBinary({
  sourceRoot,
  targetDir: join(process.env.RUNNER_TEMP, `formatter-${role}-target`),
  binary,
  receipt,
  role,
});
assert.equal(build.sourceSha, expectedSource);
assert(build.rustc.startsWith("rustc 1.100.0 "));
writeJson(join(output, "payload.json"), {
  schema: "vize.normal-cli-qualification-payload",
  version: 1,
  role,
  source: build.sourceSha,
  tree: build.treeSha,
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
  buildReceiptBytes: readFileSync(receipt).length,
  purpose: "prebuilt unchanged normal CLI; separate measurement job performs no compilation",
});
