/** Prepare the authenticated existing workload; never run a candidate timing. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, realpathSync, mkdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  sha256,
  writeJson,
} from "../../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { verifyArtifact } from "../verify-normal-artifact.ts";

const [source, cli, receipt, owner] = process.argv.slice(2);
assert(
  source && cli && receipt && owner,
  "source/normal CLI/build receipt/evidence owner required",
);
assert.match(source, /^[a-f0-9]{40}$/u);
assert(!existsSync(owner), "fresh control owner required");
mkdirSync(owner, { recursive: true });
const artifact = verifyArtifact(dirname(realpathSync(cli)), source, "base");
writeJson(join(owner, "artifact-binding.json"), artifact);
const generator = fileURLToPath(
  new URL("../../tools/benchmarks/scripts/generate.mjs", import.meta.url),
);
assert.equal(sha256(generator), "05b0e726cf92f18895fd044c5296072104576fc7ed2e430c5d48e296f1a3b1c8");
const generatorModule: unknown = await import(pathToFileURL(generator).href);
assert(
  generatorModule && typeof generatorModule === "object" && "generateCorpus" in generatorModule,
);
assert(typeof generatorModule.generateCorpus === "function");
const require = createRequire(resolve("tests/package.json"));
const vue = dirname(realpathSync(require.resolve("vue/package.json")));
const backend = realpathSync("node_modules/@typescript/typescript-linux-x64/lib/tsc");
const input = join(resolve(owner), "input");
generatorModule.generateCorpus({ fileCount: 1000, benchDir: input });
const configPath = join(input, "tsconfig.json");
const config: unknown = JSON.parse(readFileSync(configPath, "utf8"));
assert(config && typeof config === "object" && "compilerOptions" in config);
assert(
  config.compilerOptions &&
    typeof config.compilerOptions === "object" &&
    "paths" in config.compilerOptions,
);
assert(config.compilerOptions.paths && typeof config.compilerOptions.paths === "object");
Object.assign(config.compilerOptions.paths, { vue: [vue] });
writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
const files = Object.fromEntries(
  ["pr-performance-observation-evidence.ts", "pr-performance-invocation-cache.ts"].map((name) => {
    const path = `tools/benchmarks/scripts/${name}`;
    return [path, sha256(fileURLToPath(new URL(`../../${path}`, import.meta.url)))];
  }),
);
writeJson(join(owner, "plan.json"), {
  source,
  cli: realpathSync(cli),
  buildReceipt: realpathSync(receipt),
  backend,
  vue,
  input,
  out: join(resolve(owner), "result"),
  observerSource: { commit: "392b2e363fc3cbf3b3b5b45990d91963b9d6fc75", files },
});
