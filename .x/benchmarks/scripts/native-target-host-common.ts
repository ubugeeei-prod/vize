/** Shared contracts for the native-only, default Vite host comparison. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Report, SourceRole } from "./imported-props-types.ts";

export const roles: SourceRole[] = ["base", "head", "aa"];
/** Each source occupies each position twice, including both predecessor orders. */
export const orders: SourceRole[][] = [
  ["base", "head", "aa"],
  ["head", "aa", "base"],
  ["aa", "base", "head"],
  ["base", "aa", "head"],
  ["aa", "head", "base"],
  ["head", "base", "aa"],
];
export const hash = (bytes: string | Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");

/**
 * Audit the separate production target, never the NAPI-enabled unit-test target/debug directory.
 * `ffi` is the native crate as the source names it: a source from before the
 * role-folder move still calls it by its recorded name.
 */
export function productionFeatures(target: string, ffi = "vize_ffi") {
  assert.equal(path.basename(target), "imported-props");
  const profile = path.join(target, "ci-opt");
  const records: {
    crate: string;
    file: string;
    sha256: string;
    features: string[];
    json: string;
  }[] = [];
  for (const [crate, library, required] of [
    ["napi", "napi", ["napi8", "serde-json"]],
    ["napi-sys", "napi_sys", ["napi8"]],
    [ffi, ffi, ["napi", "legacy"]],
  ] as const) {
    const files: string[] = [];
    const legacy = path.join(profile, ".fingerprint");
    if (fs.existsSync(legacy))
      for (const name of fs.readdirSync(legacy).sort())
        if (name.startsWith(`${crate}-`))
          files.push(path.join(legacy, name, `lib-${library}.json`));
    // Cargo 1.100's emitted unit layout is also used by collectUnitEvidence.
    const units = path.join(profile, "build", crate);
    if (fs.existsSync(units))
      for (const name of fs.readdirSync(units).sort())
        if (/^[a-f0-9]{16}$/u.test(name))
          files.push(path.join(units, name, "fingerprint", `lib-${library}.json`));
    for (const file of files) {
      if (!fs.existsSync(file)) continue;
      const bytes = fs.readFileSync(file);
      const raw = JSON.parse(bytes.toString("utf8")) as { features: string };
      const features: unknown = JSON.parse(raw.features);
      assert(Array.isArray(features) && features.every((value) => typeof value === "string"));
      assert(
        !features.includes("dyn-symbols") && !features.includes("noop"),
        `${crate}: test-only features must not enter any production library fingerprint`,
      );
      for (const feature of required) assert(features.includes(feature), `${crate}: ${feature}`);
      records.push({
        crate,
        file: path.relative(target, file),
        sha256: hash(bytes),
        features,
        json: bytes.toString("utf8"),
      });
    }
    assert(
      records.some((record) => record.crate === crate),
      `${crate}: retain actual Cargo feature proof`,
    );
  }
  return records;
}

/** Require the original complete qualification; a partial attempt cannot feed the host. */
export function originalReport(value: Report): Report {
  assert.equal(value.schema, "vize.importedPropsComparison.v1");
  assert.equal(value.status, "measured");
  assert.equal(value.fixture.components, 1000);
  assert.equal(value.fixture.environments, 3);
  assert.equal(value.recipe.profile, "ci-opt");
  assert.equal(value.recipe.features, "napi,legacy");
  assert.equal(value.samples.length, 567);
  assert.equal(value.vue.length, 21);
  assert.deepEqual(value.recipe.threads, [1, 4, 16]);
  assert.deepEqual(value.recipe.chunks, [32, 128, 1000]);
  assert.equal(value.recipe.rounds, 3);
  assert.deepEqual(value.recipe.sources, roles);
  const census = value.samples.map((x) =>
    [x.side, x.mode, x.modules, x.threads, x.chunk, x.round].join("/"),
  );
  const expected: string[] = [];
  const shapes = [
    ["inline", 1],
    ["local", 1],
    ["barrel", 200],
    ["barrel", 800],
    ["unique", 1],
    ["separate", 20],
    ["pug", 1],
  ] as const;
  for (const side of roles)
    for (const [mode, modules] of shapes)
      for (const threads of [1, 4, 16])
        for (const chunk of [32, 128, 1000])
          for (const round of [0, 1, 2])
            expected.push([side, mode, modules, threads, chunk, round].join("/"));
  assert.deepEqual(census.sort(), expected.sort(), "retain every exact original matrix cell");
  const vue = shapes.flatMap(([mode, modules]) =>
    [0, 1, 2].map((round) => [mode, modules, round].join("/")),
  );
  assert.deepEqual(
    value.vue.map((row) => [row.mode, row.modules, row.round].join("/")).sort(),
    vue.sort(),
  );
  for (const side of roles) {
    const source = value.sources[side];
    assert(source);
    assert.match(source.sha, /^[0-9a-f]{40}$/u);
    assert.match(source.imageSha256 ?? "", /^[0-9a-f]{64}$/u);
    assert.match(source.token, /^[0-9a-f]{32}$/u);
  }
  assert.equal(value.sources.base?.imageSha256, value.sources.aa?.imageSha256);
  assert.equal(value.sources.base?.token, value.sources.aa?.token);
  return value;
}

/** Keep inherited native/library overrides out of the bundler and its own addon. */
export function hostEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(source).filter(
      ([key]) =>
        !/^(?:VIZE_|NAPI_RS_|DYLD_|LD_|NPM_CONFIG_)/iu.test(key) &&
        ![
          "NODE_OPTIONS",
          "NODE_PATH",
          "NODE_V8_COVERAGE",
          "LIBRARY_PATH",
          "BATCH",
          "TIMINGS_FILE",
        ].includes(key.toUpperCase()),
    ),
  );
}

/** Every timed invocation starts without Vite optimizer or Vize disk results. */
export function clearHostCaches(root: string): void {
  for (const entry of ["dist", ".vize", "node_modules/.vize", "node_modules/.vite"]) {
    fs.rmSync(path.join(root, entry), { recursive: true, force: true });
    assert(!fs.existsSync(path.join(root, entry)));
  }
}

export interface OutputFile {
  path: string;
  bytes: number;
  sha256: string;
}
/** Read all output bytes, including assets/maps; file-name-only comparisons are insufficient. */
export function outputFiles(root: string): OutputFile[] {
  const files: OutputFile[] = [];
  const visit = (directory: string) => {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name),
        info = fs.lstatSync(file);
      assert(!info.isSymbolicLink(), "build outputs must be concrete files");
      if (info.isDirectory()) visit(file);
      else {
        const bytes = fs.readFileSync(file);
        files.push({
          path: path.relative(root, file).split(path.sep).join("/"),
          bytes: bytes.length,
          sha256: hash(bytes),
        });
      }
    }
  };
  visit(root);
  return files;
}
