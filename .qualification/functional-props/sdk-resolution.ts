/** Read-only TypeScript6 resolution evidence, outside all product timings. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { object, parseJson, sha } from "./protocol.ts";
import type { SdkSnapshot } from "./sdk-provider.ts";
export type TypeScript = typeof import("typescript");
export function loadTs6(manifest: string, manifestSha256: string): TypeScript {
  const bytes = fs.readFileSync(manifest);
  assert.equal(sha(bytes), manifestSha256);
  assert.equal(object(parseJson(bytes.toString("utf8"))).version, "6.0.3");
  const api = createRequire(manifest)("./lib/typescript.js") as TypeScript;
  assert.equal(api.version, "6.0.3");
  assert.equal(typeof api.resolveModuleName, "function");
  return api;
}
export function verifySdkResolution(
  project: string,
  snapshot: SdkSnapshot,
  vue: string,
  ts: TypeScript,
): unknown {
  const providerRoot = path.join(project, "node_modules/vize"),
    caller = path.join(project, "src/sdk-consumer.ts");
  const config = object(parseJson(fs.readFileSync(path.join(project, "tsconfig.json"), "utf8"))),
    options = object(config.compilerOptions);
  assert.equal(options.module, "ESNext");
  assert.equal(options.moduleResolution, "Bundler");
  assert.equal(options.skipLibCheck, false);
  for (const key of [
    "paths",
    "baseUrl",
    "noResolve",
    "noDtsResolution",
    "moduleSuffixes",
    "customConditions",
    "preserveSymlinks",
  ])
    assert.ok(!(key in options), `forced SDK resolution: ${key}`);
  const peer = (from: string) =>
    fs.realpathSync(path.dirname(createRequire(from).resolve("vue/package.json")));
  assert.equal(peer(caller), fs.realpathSync(vue));
  assert.equal(peer(path.join(providerRoot, "virtual-ts.d.mts")), fs.realpathSync(vue));
  const compilerOptions: import("typescript").CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: false,
    target: ts.ScriptTarget.ESNext,
    types: [],
  };
  const resolve = (name: string, from: string): string => {
    const result = ts.resolveModuleName(
      name,
      from,
      compilerOptions,
      ts.sys,
      undefined,
      undefined,
      ts.ModuleKind.ESNext,
    ).resolvedModule;
    assert.ok(result, `unresolved public SDK dependency: ${name}`);
    return fs.realpathSync(result.resolvedFileName);
  };
  const entry = resolve("vize/virtual-ts", caller);
  assert.equal(entry, fs.realpathSync(path.join(providerRoot, "virtual-ts.d.mts")));
  const raw = resolve("./virtual-ts-raw-props.js", entry);
  assert.equal(raw, fs.realpathSync(path.join(providerRoot, "virtual-ts-raw-props.d.ts")));
  const generated = resolve("./generated/content-mapper-types.js", raw);
  assert.equal(
    generated,
    fs.realpathSync(path.join(providerRoot, "generated/content-mapper-types.d.ts")),
  );
  const projectVue = resolve("vue", caller),
    helperVue = resolve("vue", entry);
  assert.equal(projectVue, helperVue);
  return {
    source: snapshot.identity.source,
    typescript: ts.version,
    publicImport: "vize/virtual-ts",
    resolution: { entry, raw, generated },
    vue: { project: projectVue, sdk: helperVue, physicalPeer: fs.realpathSync(vue) },
    credit: { normalCli: false, performance: false },
  };
}
