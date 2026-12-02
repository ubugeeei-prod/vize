/** Resolve the existing frozen-lock providers; never create a product build. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { env, fatalUtf8, object, parseJson, save, sha, string } from "./protocol.ts";
const root = path.dirname(fileURLToPath(import.meta.url));
const request = createRequire(path.join(env("GITHUB_WORKSPACE"), "tests/package.json"));
const compiler = request.resolve("typescript/package.json"),
  compilerBytes = fs.readFileSync(compiler);
const compilerManifest = object(parseJson(fatalUtf8(compilerBytes)));
assert.equal(string(compilerManifest.version), "6.0.3");
assert.equal(
  sha(compilerBytes),
  "9332e97c30d3e53ed54910b89207ed657fb444066484df6e5b6965bf130865e9",
);
const main = createRequire(path.join(env("GITHUB_WORKSPACE"), "package.json"));
const types = main.resolve("@types/node/package.json");
const backend = main.resolve("@typescript/typescript-linux-x64/package.json");
const backendRoot = path.dirname(backend),
  backendManifest = object(parseJson(fatalUtf8(fs.readFileSync(backend))));
assert.equal(backendManifest.name, "@typescript/typescript-linux-x64");
assert.equal(backendManifest.version, "7.0.2");
const corsa = fs.realpathSync(path.join(backendRoot, "lib/tsc"));
assert.equal(
  sha(fs.readFileSync(corsa)),
  "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4",
);
const vue = fs.realpathSync(path.dirname(request.resolve("vue/package.json")));
assert.equal(
  sha(fs.readFileSync(path.join(vue, "package.json"))),
  "cee6c3f39c78ad85415fa0afbfd19fd3f9fdee0f04d92f1d33ce1fcc3ad757b9",
);
fs.mkdirSync(path.join(root, "node_modules/@types"), { recursive: true });
for (const [name, target] of [
  ["typescript", path.dirname(compiler)],
  ["@types/node", path.dirname(types)],
]) {
  const link = path.join(root, "node_modules", name!);
  assert.ok(!fs.existsSync(link));
  fs.symlinkSync(target!, link, "dir");
}
fs.appendFileSync(
  env("GITHUB_ENV"),
  `TS6_PACKAGE_JSON=${compiler}\nCORSA_PATH=${corsa}\nVUE_PACKAGE_ROOT=${vue}\n`,
);
save(path.join(env("EVIDENCE"), "provider-provision.json"), {
  compiler,
  types,
  compilerManifestSha256: sha(compilerBytes),
  corsa,
  corsaSha256: sha(fs.readFileSync(corsa)),
  corsaPackageJson: backend,
  corsaPackageJsonSha256: sha(fs.readFileSync(backend)),
  vue,
  vuePackageJsonSha256: sha(fs.readFileSync(path.join(vue, "package.json"))),
  builds: 0,
});
