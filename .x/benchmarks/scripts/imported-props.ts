/** Exact-source comparison for #13558 and #13569 using the reporter's 1,000 SFCs. */
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertDeclarationInventory } from "./imported-props-declarations.ts";
import { separateDependencies } from "./imported-props-fixture.ts";
import { profileNative } from "./imported-props-profile.ts";
import { predatesRoleMove, sourceCrate, thirdPartyLockIdentity } from "./role-move-consumer.ts";
import type { BinaryLike } from "node:crypto";
import type {
  Report,
  SourceRole,
  SourceBuild,
  NativeReceipt,
  VueReceipt,
  PropsMode,
} from "./imported-props-types.ts";

const hash = (bytes: BinaryLike): string => createHash("sha256").update(bytes).digest("hex");
const here = path.dirname(fileURLToPath(import.meta.url));
const worker = path.join(here, "imported-props-worker.ts");
const generator = new URL(
  "../fixtures/client-vue-resolution-13795/generate.mjs.txt",
  import.meta.url,
);
const manifest = JSON.parse(fs.readFileSync(new URL("inputs.json", generator), "utf8")) as {
  files: Record<string, { bytes: number; sha256: string }>;
};
const generatorBytes = fs.readFileSync(generator);
assert.deepEqual(
  { bytes: generatorBytes.length, sha256: hash(generatorBytes) },
  manifest.files["generate.mjs.txt"],
);
const [baseInput, headInput, outInput] = process.argv.slice(2);
assert(baseInput && headInput && outInput);
const out = path.resolve(outInput);
assert(!fs.existsSync(out), "comparison output must be a fresh directory");
fs.mkdirSync(out, { recursive: true });
const report: Report = {
  schema: "vize.importedPropsComparison.v1",
  status: "attempt",
  node: process.version,
  machine: {
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus(),
    availableParallelism: os.availableParallelism(),
  },
  fixture: {
    generatorSha256: hash(generatorBytes),
    components: 1000,
    environments: 3,
    uniqueScriptsControl: true,
    uniqueDependenciesControl: true,
    pugIncludesControl: true,
  },
  recipe: {
    profile: "ci-opt",
    features: "napi,legacy",
    threads: [1, 4, 16],
    chunks: [32, 128, 1000],
    rounds: 3,
    sources: ["base", "head", "aa"],
  },
  sources: {},
  samples: [],
  vue: [],
};
const median = (values: number[]): number => {
  const value = [...values].sort((a, b) => a - b).at(Math.floor(values.length / 2));
  assert(value !== undefined);
  return value;
};
// A dev edit compiles one component alone. Its cost does not depend on the
// batch chunk, so one chunk size measures it.
const edits = (chunk: number): number => (chunk === report.recipe.chunks[0] ? 9 : 0);
const retain = () =>
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2) + "\n");
retain();
function run(
  program: string,
  args: string[],
  cwd: string,
  name: string,
  extra: Record<string, string> = {},
): string {
  const result = spawnSync(program, args, {
    cwd,
    env: { ...process.env, ...extra },
    encoding: "utf8",
    maxBuffer: 32 << 20,
  });
  fs.writeFileSync(path.join(out, name + ".log"), (result.stdout ?? "") + (result.stderr ?? ""));
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${name}: ${result.stderr?.slice(-3000)}`);
  return result.stdout;
}
function build(input: string, role: Exclude<SourceRole, "aa">, expected?: string): string {
  const root = fs.realpathSync(path.resolve(input));
  const git = (...args: string[]): string =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const sha = git("rev-parse", "HEAD");
  assert.match(sha, /^[0-9a-f]{40}$/u);
  if (expected) assert.equal(sha, expected);
  assert.equal(git("diff", "--name-only", "HEAD"), "", "source must match the committed tree");
  const token = randomBytes(16).toString("hex");
  const target = path.join(root, "target/imported-props");
  // A checkout from before the role-folder move names the crate as it was then.
  const ffi = sourceCrate(root, "vize_ffi");
  const args = ["build", "--locked", "--profile", "ci-opt", "-p", ffi, "--features", "napi,legacy"];
  const source: SourceBuild = {
    root,
    sha,
    tree: git("rev-parse", "HEAD^{tree}"),
    token,
    target,
    cargoArgs: args,
    rustc: execFileSync("rustc", ["-Vv"], { encoding: "utf8" }),
    lockSha256: hash(fs.readFileSync(path.join(root, "Cargo.lock"))),
  };
  report.sources[role] = source;
  retain();
  const declarations = path.join(out, `declarations-${role}`);
  fs.mkdirSync(declarations);
  run("cargo", args, root, `build-${role}`, {
    CARGO_TARGET_DIR: target,
    VIZE_NATIVE_BUILD_TOKEN: token,
    NAPI_TYPE_DEF_TMP_FOLDER: declarations,
  });
  const definitions = fs.readFileSync(path.join(declarations, ffi), "utf8");
  source.declarations = definitions
    .trim()
    .split("\n")
    .map((line) => {
      const definition = JSON.parse(line) as Record<string, unknown>;
      delete definition.original_name;
      return definition;
    })
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  assert(source.declarations.length > 100, "retain the complete generated declaration inventory");
  const name =
    process.platform === "win32"
      ? `${ffi}.dll`
      : process.platform === "darwin"
        ? `lib${ffi}.dylib`
        : `lib${ffi}.so`;
  const image = path.join(out, `${role}.node`);
  fs.copyFileSync(path.join(target, "ci-opt", name), image);
  source.image = image;
  source.imageSha256 = hash(fs.readFileSync(image));
  retain();
  return image;
}
const baseImage = build(baseInput, "base", process.env.IMPORTED_PROPS_BASE_SHA);
const headImage = build(headInput, "head", process.env.IMPORTED_PROPS_HEAD_SHA);
const images: Record<SourceRole, string> = { base: baseImage, head: headImage, aa: baseImage };
function sourceFor(role: SourceRole): SourceBuild {
  const source = report.sources[role];
  assert(source);
  return source;
}
// The A/A role uses the very same baseline image and token. Its fresh-process
// samples quantify host/runtime variation without another compiler build.
report.sources.aa = { ...sourceFor("base") };
// Across the role-folder move the workspace crates were renamed, so only the
// third-party packages of the two locks can be required to match.
if (predatesRoleMove(sourceFor("base").root) === predatesRoleMove(sourceFor("head").root))
  assert.equal(sourceFor("base").lockSha256, sourceFor("head").lockSha256);
else
  assert.equal(
    thirdPartyLockIdentity(path.join(sourceFor("base").root, "Cargo.lock")),
    thirdPartyLockIdentity(path.join(sourceFor("head").root, "Cargo.lock")),
  );
assertDeclarationInventory(sourceFor("head").declarations, sourceFor("base").declarations);
// Functional gates use their own processes and fixture. They cannot warm the
// measured processes' source caches or change the original 567+21 samples.
let observableControls: string | undefined;
for (const side of report.recipe.sources) {
  const receipt = path.join(out, `observables-${side}.json`);
  run(
    process.execPath,
    [
      path.join(here, "imported-props-observables.ts"),
      images[side],
      path.join(out, "observable-fixture"),
      receipt,
    ],
    out,
    `observables-${side}`,
    { RAYON_NUM_THREADS: "4" },
  );
  const controls = JSON.parse(fs.readFileSync(receipt, "utf8")) as {
    bindingSha256: string;
    buildToken: string | null;
    controls: unknown;
  };
  assert.equal(controls.bindingSha256, sourceFor(side).imageSha256);
  assert.equal(controls.buildToken, sourceFor(side).token);
  const retained = JSON.stringify(controls.controls);
  observableControls ??= retained;
  assert.equal(
    retained,
    observableControls,
    "preserve complete native callback traces and outputs",
  );
  report.observables ??= {};
  report.observables[side] = { receipt: path.basename(receipt), ...controls };
  retain();
}
const provider = path.join(out, "provider");
run(
  process.platform === "win32" ? process.execPath : "npm",
  [
    ...(process.platform === "win32"
      ? [path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js")]
      : []),
    "install",
    "--prefix",
    provider,
    "--save-exact",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "@vue/compiler-sfc@3.5.46",
    "vue@3.5.46",
    "typescript@6.0.3",
    "pug@3.0.4",
  ],
  out,
  "install-oracle",
);
report.oracleLockSha256 = hash(fs.readFileSync(path.join(provider, "package-lock.json")));
const fixturePath = path.join(out, "fixture");
fs.mkdirSync(fixturePath);
const fixture = fs.realpathSync(fixturePath);
fs.writeFileSync(path.join(out, "generate.mjs"), generatorBytes);
const outputs = new Map<string, string>();
const cases: [PropsMode, number][] = [
  ["inline", 1],
  ["local", 1],
  ["barrel", 200],
  ["barrel", 800],
  ["unique", 1],
  ["separate", 20],
  ["pug", 1],
];
for (const [mode, modules] of cases) {
  const shape = `${mode}-${modules}`;
  run(
    process.execPath,
    [
      path.join(out, "generate.mjs"),
      "1000",
      "0",
      ["unique", "separate", "pug"].includes(mode) ? "local" : mode,
      String(modules),
    ],
    fixture,
    `generate-${shape}`,
  );
  if (mode === "unique") {
    // Negative sharing control: every component has distinct script bytes.
    // This checks cache misses as well as the reporter's shared-script case.
    for (const [index, name] of fs
      .readdirSync(path.join(fixture, "src/components"))
      .sort()
      .entries()) {
      const file = path.join(fixture, "src/components", name);
      const source = fs.readFileSync(file, "utf8");
      fs.writeFileSync(
        file,
        source.replace(
          '<script setup lang="ts">',
          `<script setup lang="ts">\nconst uniqueMarker = ${index};`,
        ),
      );
    }
  }
  if (mode === "pug") {
    fs.writeFileSync(path.join(fixture, "src/shared.pug"), "div {{ props.label }}\n");
    for (const name of fs.readdirSync(path.join(fixture, "src/components"))) {
      const file = path.join(fixture, "src/components", name);
      const source = fs.readFileSync(file, "utf8");
      const start = source.indexOf("<template>");
      assert(start >= 0);
      const index = name.match(/Item(\d+)\.vue/u)?.at(1);
      assert(index !== undefined);
      fs.writeFileSync(
        file,
        source.slice(0, start) +
          `<template lang="pug">\ninclude ../shared.pug\nspan ${index}\n</template>\n`,
      );
    }
  }
  fs.writeFileSync(
    path.join(fixture, "tsconfig.json"),
    '{"compilerOptions":{"moduleResolution":"bundler","strict":true},"include":["src"]}\n',
  );
  const dependencies =
    mode === "separate"
      ? separateDependencies(fixture, modules)
      : mode === "inline"
        ? []
        : [
            "tsconfig.json",
            "src/tsconfig.json",
            "src/components/tsconfig.json",
            "src/types.ts",
            ...(mode === "pug" ? ["src/shared.pug"] : []),
            ...(mode === "barrel"
              ? [
                  "src/models/index.ts",
                  ...Array.from({ length: modules }, (_, index) => `src/models/Model${index}.ts`),
                ]
              : []),
          ]
            .map((name) => path.join(fixture, name))
            .sort();
  fs.writeFileSync(path.join(fixture, "dependencies.json"), JSON.stringify(dependencies));
  const inventory = fs
    .readdirSync(path.join(fixture, "src"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      const bytes = fs.readFileSync(file);
      return { path: path.relative(fixture, file), bytes: bytes.length, sha256: hash(bytes) };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(path.join(out, `inputs-${shape}.json`), JSON.stringify(inventory, null, 2));
  for (let round = 0; round < report.recipe.rounds; round++) {
    const oracleReceipt = path.join(out, `vue-${shape}-${round}.json`);
    run(
      process.execPath,
      [worker, "vue", provider, fixture, "1000", oracleReceipt],
      out,
      `vue-${shape}-${round}`,
    );
    report.vue.push({
      mode,
      modules,
      round,
      ...(JSON.parse(fs.readFileSync(oracleReceipt, "utf8")) as VueReceipt),
    });
    for (const threads of round % 2 ? [16, 4, 1] : [1, 4, 16]) {
      for (const chunk of round % 2 ? [1000, 128, 32] : [32, 128, 1000]) {
        const start = (round + threads + chunk) % report.recipe.sources.length;
        const sides = [
          ...report.recipe.sources.slice(start),
          ...report.recipe.sources.slice(0, start),
        ];
        for (const side of sides) {
          const name = `${side}-${shape}-t${threads}-c${chunk}-r${round}`;
          const receipt = path.join(out, name + ".json");
          run(
            process.execPath,
            [worker, "native", images[side], fixture, String(chunk), receipt, String(edits(chunk))],
            out,
            name,
            { RAYON_NUM_THREADS: String(threads) },
          );
          const sample = JSON.parse(fs.readFileSync(receipt, "utf8")) as NativeReceipt;
          assert.equal(sample.bindingSha256, sourceFor(side).imageSha256);
          assert.equal(sample.buildToken, sourceFor(side).token);
          const expected = outputs.get(shape) ?? sample.cold.output.sha256;
          assert.equal(
            sample.cold.output.sha256,
            expected,
            "all threads, chunks and source images must return identical complete results",
          );
          outputs.set(shape, expected);
          const compatibilityKey = `${shape}-compatibility`;
          const expectedCompatibility =
            outputs.get(compatibilityKey) ?? sample.compatibility.sha256;
          assert.equal(
            sample.compatibility.sha256,
            expectedCompatibility,
            "both public APIs must retain optional metadata and complete error rows",
          );
          outputs.set(compatibilityKey, expectedCompatibility);
          report.samples.push({
            mode,
            modules,
            round,
            threads,
            chunk,
            side,
            receipt: path.basename(receipt),
            cold: {
              wallMs: sample.cold.wallMs,
              cpuMs: sample.cold.cpuMs,
              calls: sample.cold.calls,
              nativeCoreMs: sample.cold.nativeCoreMs,
              rssBytes: sample.cold.rssBytes,
              maxRssKiB: sample.cold.maxRssKiB,
            },
            warm: {
              wallMs: sample.warm.wallMs,
              cpuMs: sample.warm.cpuMs,
              calls: sample.warm.calls,
              nativeCoreMs: sample.warm.nativeCoreMs,
              rssBytes: sample.warm.rssBytes,
              maxRssKiB: sample.warm.maxRssKiB,
            },
            ...(sample.editWallMs.length ? { editMs: median(sample.editWallMs) } : {}),
          });
          retain();
          process.stdout.write(
            `${name}: ${sample.cold.wallMs.toFixed(1)}ms wall, ${sample.cold.cpuMs.toFixed(1)}ms CPU\n`,
          );
        }
      }
    }
  }
  profileNative(run, worker, images.head, fixture, out, shape);
}
report.status = "measured";
retain();
const lines = [
  "| props | threads | chunk | source | cold wall ms | cold CPU ms | warm wall ms | warm CPU ms |",
  "| :-- | --: | --: | :-- | --: | --: | --: | --: |",
];
const editLines = [
  "",
  "Single edit: one component compiled alone for both targets, no window held (median ms)",
  "",
  `| props | threads | ${report.recipe.sources.join(" | ")} |`,
  `| :-- | --: | ${report.recipe.sources.map(() => "--:").join(" | ")} |`,
];
for (const mode of ["inline", "local", "barrel", "unique", "separate", "pug"]) {
  for (const modules of mode === "barrel" ? [200, 800] : mode === "separate" ? [20] : [1]) {
    for (const threads of report.recipe.threads) {
      for (const chunk of report.recipe.chunks) {
        for (const side of report.recipe.sources) {
          const rows = report.samples.filter(
            (row) =>
              row.mode === mode &&
              row.modules === modules &&
              row.threads === threads &&
              row.chunk === chunk &&
              row.side === side,
          );
          lines.push(
            `| ${mode}-${modules} | ${threads} | ${chunk} | ${side} | ${(["cold", "warm"] as const).flatMap((phase) => (["wallMs", "cpuMs"] as const).map((metric) => median(rows.map((row) => row[phase][metric])).toFixed(1))).join(" | ")} |`,
          );
        }
      }
      const edited = report.recipe.sources.map((side) =>
        report.samples.flatMap((row) =>
          row.mode === mode &&
          row.modules === modules &&
          row.threads === threads &&
          row.side === side &&
          row.editMs !== undefined
            ? [row.editMs]
            : [],
        ),
      );
      if (edited.every((values) => values.length))
        editLines.push(
          `| ${mode}-${modules} | ${threads} | ${edited.map((values) => median(values).toFixed(2)).join(" | ")} |`,
        );
    }
  }
}
lines.push(...editLines);
fs.writeFileSync(path.join(out, "summary.md"), lines.join("\n") + "\n");
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
