import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { generateCorpus } from "../tools/benchmarks/scripts/generate.mjs";
import {
  corpusInventory,
  observationEnvironment,
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { qualifyCheck } from "../tools/benchmarks/scripts/pr-performance-observation-check.ts";
import { packet, parseCampaignPlan } from "./cache-campaign.ts";

const plan = parseCampaignPlan(
  JSON.parse(readFileSync(".qualification/cache-campaign.json", "utf8")) as unknown,
);
const evidence = resolve("../evidence");
mkdirSync(evidence, { recursive: true });
assert.equal(sha256(plan.corpus.generator), plan.corpus.generatorSha256);
const require = createRequire(resolve("tests/package.json"));
const vue = dirname(realpathSync(require.resolve("vue/package.json")));
const vuePackage = join(vue, "package.json");
const vueMetadata: unknown = JSON.parse(readFileSync(vuePackage, "utf8"));
assert(vueMetadata !== null && typeof vueMetadata === "object" && "version" in vueMetadata);
assert.equal(vueMetadata.version, plan.runtime.vueVersion);
assert.equal(sha256(vuePackage), plan.runtime.vuePackageJsonSha256);
const backend = realpathSync("node_modules/@typescript/typescript-linux-x64/lib/tsc");
assert.equal(sha256(backend), plan.runtime.corsaSha256);
const version = spawnSync(backend, ["--version"], { encoding: "utf8" });
assert.equal(version.status, 0);
assert.equal(version.stdout.trim(), plan.runtime.corsaVersion);
const temporary = process.env.RUNNER_TEMP;
assert(temporary, "RUNNER_TEMP is required");
const input = join(temporary, "pr-performance-inputs");
assert.equal(existsSync(input), false, "fresh input owner required");
generateCorpus({ fileCount: plan.corpus.sfcCount, benchDir: input });
const configPath = join(input, "tsconfig.json");
const config: unknown = JSON.parse(readFileSync(configPath, "utf8"));
assert(config !== null && typeof config === "object" && "compilerOptions" in config);
const options = config.compilerOptions;
assert(options !== null && typeof options === "object" && "paths" in options);
const paths = options.paths;
assert(paths !== null && typeof paths === "object");
Object.assign(paths, { vue: [vue] });
writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
const corpus = corpusInventory(input);
assert.equal(
  corpus.sha256,
  plan.corpus.completeOriginalInventorySha256,
  "complete original corpus changed",
);
writeJson(join(evidence, "corpus.json"), corpus);
writeJson(join(evidence, "runtime.json"), {
  input,
  backend,
  vue,
  vuePackageSha256: sha256(vuePackage),
  backendSha256: sha256(backend),
});
const frozen = packet(readFileSync(".qualification/original-full-packet.json"));
const diagnosticPacket = {
  files: frozen.files,
  errorCount: frozen.errorCount,
  warningCount: frozen.warningCount,
  fileCount: frozen.fileCount,
};
for (const [lane, threads] of [
  ["check-1", 1],
  ["check-max", "max"],
] as const) {
  for (const side of ["base", "head"] as const) {
    const receipt: unknown = JSON.parse(
      readFileSync(join(evidence, "build", side + ".json"), "utf8"),
    );
    assert(
      receipt !== null &&
        typeof receipt === "object" &&
        "binary" in receipt &&
        typeof receipt.binary === "string",
    );
    const owner = join(evidence, "preflight-cache", lane, side);
    const env = observationEnvironment(threads);
    env.GOMAXPROCS = threads === 1 ? "1" : "8";
    for (const [name, child] of [
      ["VIZE_CANON_CACHE_ROOT", "canon"],
      ["XDG_CACHE_HOME", "xdg"],
      ["TMPDIR", "tmp"],
    ] as const) {
      mkdirSync(join(owner, child), { recursive: true });
      env[name] = join(owner, child);
    }
    const args = [
      "check",
      ".",
      "--quiet",
      "--no-config",
      "--tsconfig",
      configPath,
      "--corsa-path",
      backend,
    ];
    if (threads === 1) args.push("--servers", "1");
    const control = qualifyCheck({
      binary: receipt.binary,
      backend,
      vueDir: vue,
      inputDir: input,
      out: join(evidence, "preflight", lane, side),
      expectedFiles: corpus.sfcFiles,
      threads,
      args,
      env,
      timeoutMs: 120000,
    });
    writeJson(join(evidence, "preflight", lane, side, "qualification.json"), control);
    assert.equal(
      control.qualified,
      true,
      control.reason ?? "native negative controls must qualify",
    );
    assert.deepEqual(
      control.baseline,
      diagnosticPacket,
      "frozen complete diagnostic packet changed",
    );
  }
}
