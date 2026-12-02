import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { generateCorpus } from "../tools/benchmarks/scripts/generate.mjs";
import {
  corpusInventory,
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { qualifyCheck } from "../tools/benchmarks/scripts/pr-performance-observation-check.ts";
import { RetentionStore, retainBinary, verifyNormalBinaries } from "./cache-campaign-retention.ts";
import {
  campaignArguments,
  campaignEnvironment,
  packet,
  parseCampaignPlan,
} from "./cache-campaign.ts";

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
const preflightRetention = join(evidence, "preflight-native");
assert(!existsSync(preflightRetention));
mkdirSync(preflightRetention);
const retained = new RetentionStore(preflightRetention);
const nativeImages = ["base", "head"].map((role) => {
  const receipt: unknown = JSON.parse(
    readFileSync(join(evidence, "build", `${role}.json`), "utf8"),
  );
  assert(
    receipt !== null &&
      typeof receipt === "object" &&
      "binary" in receipt &&
      typeof receipt.binary === "string",
  );
  assert(role === "base" || role === "head");
  return retainBinary(retained, receipt.binary, role);
});
nativeImages.push(retainBinary(retained, backend, "corsa"));
writeJson(join(preflightRetention, "normal-binaries.json"), nativeImages);
verifyNormalBinaries(preflightRetention, nativeImages, plan.runtime.corsaSha256);
const version = spawnSync(backend, ["--version"], { encoding: "utf8", timeout: 10_000 });
writeJson(join(preflightRetention, "backend-version.json"), {
  command: [backend, "--version"],
  status: version.status,
  signal: version.signal,
  error: version.error?.message ?? null,
  stdout: version.stdout,
  stderr: version.stderr,
});
assert.equal(version.error, undefined);
assert.equal(version.signal, null);
assert.equal(version.stderr, "");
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
for (const lane of plan.lanes) {
  const threads = lane === "check-max" ? "max" : 1;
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
    const env = campaignEnvironment(lane);
    const args = campaignArguments(lane, input, backend);
    // qualifyCheck owns the single JSON-reporting flag for its untimed witnesses.
    const format = args.indexOf("--format");
    if (format >= 0) {
      assert.equal(args[format + 1], "json");
      args.splice(format, 2);
    }
    const control = qualifyCheck({
      binary: realpathSync(".qualification/preflight-native.ts"),
      backend,
      vueDir: vue,
      inputDir: input,
      out: join(evidence, "preflight", lane, side),
      expectedFiles: corpus.sfcFiles,
      threads,
      args,
      env: {
        ...env,
        VIZE_PREFLIGHT_BINARY: receipt.binary,
        VIZE_PREFLIGHT_RETENTION: preflightRetention,
        VIZE_PREFLIGHT_ROLE: side,
        VIZE_PREFLIGHT_LANE: lane,
      },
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
