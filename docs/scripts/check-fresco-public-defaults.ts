/** Qualify documented defaults through a fresh, production-built public package. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  frescoGenericDefaultContracts,
  frescoPublicDefaults,
} from "./fresco-public-defaults/contracts.ts";
import {
  materializeFrescoTestingGuide,
  testingGuide,
  verifyTestingGuideTap,
} from "./fresco-public-defaults/testing-guide.ts";
import {
  markdownGuide,
  materializeFrescoMarkdownGuide,
} from "./fresco-markdown-guide/contracts.ts";

const root = realpathSync(resolve(import.meta.dirname, "../.."));
const evidence = resolve(root, "docs-render-evidence/fresco-public-defaults");
mkdirSync(evidence, { recursive: true });

function command(
  name: string,
  executable: string,
  args: string[],
  cwd = root,
  env = process.env,
): string {
  const result = spawnSync(executable, args, { cwd, env, encoding: "utf8", timeout: 240_000 });
  writeFileSync(join(evidence, `${name}.stdout.log`), result.stdout ?? "");
  writeFileSync(join(evidence, `${name}.stderr.log`), result.stderr ?? "");
  writeFileSync(
    join(evidence, `${name}.status.json`),
    `${JSON.stringify({ executable, args, cwd, nodeEnv: env.NODE_ENV ?? null, status: result.status, signal: result.signal, error: result.error?.message }, null, 2)}\n`,
  );
  if (result.error) throw result.error;
  assert.equal(result.signal, null, `${name}: child must not be signalled`);
  assert.equal(result.status, 0, `${name}: ${(result.stderr || result.stdout).slice(-6000)}`);
  return result.stdout;
}

function digest(filename: string): string {
  return createHash("sha256").update(readFileSync(filename)).digest("hex");
}

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filename = join(directory, entry.name);
    assert.ok(!entry.isSymbolicLink(), `No linked package artifact: ${filename}`);
    return entry.isDirectory() ? files(filename) : [filename];
  });
}

const sourceSha = command("source", "git", ["rev-parse", "HEAD"]).trim();
if (process.env.GITHUB_SHA) assert.equal(sourceSha, process.env.GITHUB_SHA);
const sourceInputs = [
  "npm/fresco",
  "npm/fresco-native/package.json",
  "npm/fresco-native/index.d.ts",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "package.json",
  "docs/scripts/check-fresco-public-defaults.ts",
  "tests/_fixtures/docs/fresco-public-defaults",
  "docs/scripts/fresco-public-defaults",
  testingGuide,
  markdownGuide,
  "docs/scripts/fresco-markdown-guide",
  "tests/_fixtures/docs/fresco-markdown-guide",
  "npm/native/scripts/native-build-receipt.mjs",
  "npm/native/scripts/formatter-history-ci-build.mjs",
  "npm/native/scripts/formatter-history-build.mts",
  "tools/support/documentation/markdown-recipes.ts",
  "tools/support/documentation/recipe-quality.ts",
  "npm/ui/scripts/reference-docs/component-defaults.ts",
  "npm/ui/scripts/reference-docs/sfc-component-defaults.ts",
  "npm/ui/scripts/reference-docs/compiled-sfc-defaults.ts",
  "npm/ui/scripts/reference-docs/component-prop-interface.ts",
] as const;
const sourceFiles = command("source-files", "git", ["ls-files", ...sourceInputs])
  .trim()
  .split("\n");
const sourceHashes = Object.fromEntries(
  sourceFiles.map((filename) => [filename, digest(join(root, filename))]),
);
assert.equal(
  command("source-status", "git", ["status", "--porcelain", "--", ...sourceInputs]).trim(),
  "",
  "Package build inputs must match the recorded revision",
);
const contracts = frescoPublicDefaults();
assert.equal(
  frescoGenericDefaultContracts.reduce((count, { name }) => count + contracts[name]!.length, 0),
  51,
);
assert.equal(
  Object.values(contracts).reduce((count, records) => count + records.length, 0),
  160,
);
for (const [name, records] of Object.entries(contracts))
  for (const record of records)
    assert.equal(
      record.documented,
      record.runtime,
      `${name}.${record.name}: authored source contract`,
    );
writeFileSync(join(evidence, "source-contracts.json"), `${JSON.stringify(contracts, null, 2)}\n`);
let allocatedConsumer: string | undefined;
const receipt: Record<string, unknown> = { schemaVersion: 1, sourceSha, sourceHashes };
try {
  allocatedConsumer = mkdtempSync(
    join(process.env.RUNNER_TEMP ?? tmpdir(), "vize-fresco-doc-consumer-"),
  );
  const consumer = realpathSync(allocatedConsumer);
  receipt.consumer = consumer;
  const location = relative(root, consumer);
  assert.ok(
    isAbsolute(location) || location === ".." || location.startsWith(`..${sep}`),
    "Consumer must be outside the checkout",
  );
  const frescoRequire = createRequire(join(root, "npm/fresco/package.json"));
  receipt.providers = Object.fromEntries(
    ["vue", "@vue/compiler-sfc", "@vitejs/plugin-vue", "vite-plus", "typescript"].map((name) => {
      const entry = realpathSync(frescoRequire.resolve(name));
      let directory = dirname(entry);
      for (;;) {
        const manifest = join(directory, "package.json");
        if (existsSync(manifest)) {
          const metadata = JSON.parse(readFileSync(manifest, "utf8"));
          if (metadata.name === name)
            return [
              name,
              {
                directory,
                version: metadata.version,
                resolution: "require",
                manifestSha256: digest(manifest),
                entrySha256: digest(entry),
              },
            ];
        }
        const parent = dirname(directory);
        assert.notEqual(parent, directory, `Missing declared provider manifest: ${name}`);
        directory = parent;
      }
    }),
  );
  rmSync(join(root, "npm/fresco/dist"), { recursive: true, force: true });
  command("build", "vp", ["run", "--filter", "./npm/fresco", "build"]);
  const builtFiles = files(join(root, "npm/fresco/dist"));
  assert.ok(builtFiles.length > 0, "fresh build must emit package files");
  receipt.buildHashes = Object.fromEntries(
    builtFiles.map((filename) => [relative(root, filename), digest(filename)]),
  );
  const packed = join(evidence, "packed");
  rmSync(packed, { recursive: true, force: true });
  mkdirSync(packed);
  command("pack", "vp", [
    "exec",
    "pnpm",
    "--dir",
    "npm/fresco",
    "pack",
    "--pack-destination",
    packed,
  ]);
  const archives = readdirSync(packed);
  assert.equal(archives.length, 1);
  const archive = join(packed, archives[0]!);
  assert.match(archive, /\.tgz$/u);
  assert.ok(lstatSync(archive).isFile() && !lstatSync(archive).isSymbolicLink());
  receipt.archive = { name: archives[0], sha256: digest(archive) };
  const packageRoot = join(consumer, "node_modules/@vizejs/fresco");
  mkdirSync(packageRoot, { recursive: true });
  command("extract", "tar", ["-xzf", archive, "--strip-components=1", "-C", packageRoot]);
  const sourceManifest = JSON.parse(readFileSync(join(root, "npm/fresco/package.json"), "utf8"));
  const packedManifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
  assert.equal(packedManifest.name, sourceManifest.name);
  assert.equal(packedManifest.version, sourceManifest.version);
  assert.deepEqual(packedManifest.exports, sourceManifest.exports);
  assert.ok(
    !JSON.stringify(packedManifest.dependencies).includes("workspace:"),
    "Pack must resolve workspace dependencies",
  );
  for (const filename of builtFiles) {
    const packedFile = join(packageRoot, relative(join(root, "npm/fresco"), filename));
    assert.ok(existsSync(packedFile), `Built artifact must be packed: ${filename}`);
    assert.equal(digest(packedFile), digest(filename), `Packed artifact bytes: ${filename}`);
  }
  const vue = realpathSync(dirname(frescoRequire.resolve("vue/package.json")));
  symlinkSync(
    vue,
    join(consumer, "node_modules/vue"),
    process.platform === "win32" ? "junction" : "dir",
  );
  receipt.vue = { directory: vue, manifestSha256: digest(join(vue, "package.json")) };
  const nativeTypesRoot = realpathSync(join(root, "npm/fresco-native"));
  const nativeTypesManifest = JSON.parse(
    readFileSync(join(nativeTypesRoot, "package.json"), "utf8"),
  ) as { name: string; version: string; types: string };
  assert.equal(nativeTypesManifest.name, "@vizejs/fresco-native");
  assert.equal(packedManifest.dependencies["@vizejs/fresco-native"], nativeTypesManifest.version);
  symlinkSync(
    nativeTypesRoot,
    join(consumer, "node_modules/@vizejs/fresco-native"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const nodeTypesRoot = realpathSync(dirname(frescoRequire.resolve("@types/node/package.json")));
  mkdirSync(join(consumer, "node_modules/@types"));
  symlinkSync(
    nodeTypesRoot,
    join(consumer, "node_modules/@types/node"),
    process.platform === "win32" ? "junction" : "dir",
  );
  receipt.typeProviders = {
    native: {
      directory: nativeTypesRoot,
      manifestSha256: digest(join(nativeTypesRoot, "package.json")),
      declarationsSha256: digest(join(nativeTypesRoot, nativeTypesManifest.types)),
    },
    node: { directory: nodeTypesRoot, manifestSha256: digest(join(nodeTypesRoot, "package.json")) },
  };
  const worker = join(consumer, "consumer.ts");
  copyFileSync(join(root, "tests/_fixtures/docs/fresco-public-defaults/consumer.ts"), worker);
  copyFileSync(
    join(root, "tests/_fixtures/docs/fresco-public-defaults/frame-buffer.ts"),
    join(consumer, "frame-buffer.ts"),
  );
  copyFileSync(
    join(root, "tests/_fixtures/docs/fresco-public-defaults/markdown.ts"),
    join(consumer, "markdown.ts"),
  );
  copyFileSync(
    join(root, "tests/_fixtures/docs/fresco-public-defaults/slider.ts"),
    join(consumer, "slider.ts"),
  );
  writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
  copyFileSync(join(evidence, "source-contracts.json"), join(consumer, "contracts.json"));
  const guide = await materializeFrescoTestingGuide(consumer, evidence);
  receipt.testingGuide = guide.identities;
  const markdown = await materializeFrescoMarkdownGuide(consumer, evidence);
  receipt.markdownGuide = { sources: markdown.identities, typeProviders: markdown.providers };
  command(
    "markdown-guide-types",
    process.execPath,
    [
      join(root, "docs/scripts/fresco-markdown-guide/typecheck.ts"),
      consumer,
      markdown.directory,
      markdown.cli,
    ],
    consumer,
  );
  command(
    "consumer-typecheck",
    process.execPath,
    [
      frescoRequire.resolve("typescript/lib/tsc.js"),
      "--ignoreConfig",
      "--noEmit",
      "--strict",
      "--verbatimModuleSyntax",
      "--erasableSyntaxOnly",
      "--allowImportingTsExtensions",
      "--target",
      "ES2023",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "--types",
      "node",
      worker,
      ...guide.modules,
      join(consumer, "markdown-guide-consumer.ts"),
      join(root, "docs/scripts/fresco-markdown-guide/compile.ts"),
      join(root, "docs/scripts/fresco-markdown-guide/typecheck.ts"),
    ],
    consumer,
  );
  const outcomes = [];
  command("markdown-guide-vize-build", process.execPath, [
    join(root, "docs/scripts/fresco-markdown-guide/compile.ts"),
    consumer,
    markdown.directory,
  ]);
  const compiledGuide = join(consumer, "markdown-compiled/markdown-guide.mjs");
  const compiledGuideSha256 = digest(compiledGuide);
  const executedEntries: Record<string, unknown> = {};
  for (const nodeEnv of ["development", "production"]) {
    const guideOutput = command(
      `testing-guide-${nodeEnv}`,
      process.execPath,
      ["--test", "--test-reporter=tap", "--test-concurrency=1", ...guide.modules],
      consumer,
      { ...process.env, NODE_ENV: nodeEnv },
    );
    verifyTestingGuideTap(guideOutput);
    assert.equal(
      readFileSync(join(evidence, `testing-guide-${nodeEnv}.stderr.log`), "utf8"),
      "",
      `${nodeEnv}: displayed examples must execute without warnings`,
    );
    for (const { filename, sha256 } of guide.identities)
      assert.equal(
        digest(join(consumer, filename)),
        sha256,
        `${filename}: executed source changed`,
      );
    const markdownObserved = join(markdown.directory, `observations-${nodeEnv}.json`);
    command(
      `markdown-guide-render-${nodeEnv}`,
      process.execPath,
      [join(consumer, "markdown-guide-consumer.ts"), compiledGuide, markdownObserved],
      consumer,
      { ...process.env, NODE_ENV: nodeEnv },
    );
    assert.equal(
      readFileSync(join(evidence, `markdown-guide-render-${nodeEnv}.stderr.log`), "utf8"),
      "",
      `${nodeEnv}: the compiled Markdown guide must execute without warnings`,
    );
    const markdownObservation = JSON.parse(readFileSync(markdownObserved, "utf8")) as {
      artifactSha256: string;
      nodeEnv: string;
    };
    assert.equal(markdownObservation.nodeEnv, nodeEnv);
    assert.equal(markdownObservation.artifactSha256, compiledGuideSha256);
    assert.equal(digest(compiledGuide), compiledGuideSha256, "Executed Vize artifact changed");
    for (const { filename, sha256 } of markdown.identities)
      assert.equal(
        digest(join(consumer, filename)),
        sha256,
        `${filename}: compiled source changed`,
      );
    const observations = join(evidence, `observations-${nodeEnv}.json`);
    rmSync(observations, { force: true });
    const result = spawnSync(
      process.execPath,
      [worker, join(consumer, "contracts.json"), join(evidence, `observations-${nodeEnv}.json`)],
      {
        cwd: consumer,
        encoding: "utf8",
        timeout: 60_000,
        env: { ...process.env, NODE_ENV: nodeEnv },
      },
    );
    writeFileSync(join(evidence, `consumer-${nodeEnv}.stdout.log`), result.stdout ?? "");
    writeFileSync(join(evidence, `consumer-${nodeEnv}.stderr.log`), result.stderr ?? "");
    outcomes.push({
      nodeEnv,
      status: result.status,
      error: result.error?.message,
      stderr: result.stderr,
      observationsPresent: existsSync(observations),
    });
    if (existsSync(observations)) {
      const observed = JSON.parse(readFileSync(observations, "utf8")) as {
        entrypoints: Record<string, string>;
      };
      executedEntries[nodeEnv] = Object.fromEntries(
        Object.entries(observed.entrypoints).map(([name, url]) => [
          name,
          { url, sha256: digest(fileURLToPath(url)) },
        ]),
      );
    }
  }
  receipt.outcomes = outcomes;
  receipt.executedEntries = executedEntries;
  for (const outcome of outcomes) {
    assert.equal(outcome.error, undefined, `${outcome.nodeEnv}: runtime process error`);
    assert.equal(outcome.observationsPresent, true, `${outcome.nodeEnv}: fresh runtime evidence`);
    assert.equal(outcome.status, 0, `${outcome.nodeEnv}: ${outcome.stderr}`);
  }
  receipt.result = "passed";
} catch (error) {
  receipt.result = "failed";
  receipt.error = String(error);
  throw error;
} finally {
  writeFileSync(join(evidence, "receipt.json"), `${JSON.stringify(receipt, null, 2)}\n`);
  if (allocatedConsumer) rmSync(allocatedConsumer, { recursive: true, force: true });
}
