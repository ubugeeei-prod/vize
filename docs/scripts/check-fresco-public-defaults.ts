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
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { componentPropDefaults } from "../../npm/ui/scripts/reference-docs/component-defaults.ts";
import { frescoSfcDefaults } from "./fresco-public-defaults/contracts.ts";

const root = resolve(import.meta.dirname, "../..");
const evidence = resolve(root, "docs-render-evidence/fresco-public-defaults");
mkdirSync(evidence, { recursive: true });

function command(name: string, executable: string, args: string[], cwd = root): string {
  const result = spawnSync(executable, args, { cwd, encoding: "utf8", timeout: 240_000 });
  writeFileSync(join(evidence, `${name}.stdout.log`), result.stdout ?? "");
  writeFileSync(join(evidence, `${name}.stderr.log`), result.stderr ?? "");
  if (result.error) throw result.error;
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
  "npm/ui/scripts/reference-docs/component-defaults.ts",
  "npm/ui/scripts/reference-docs/sfc-component-defaults.ts",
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
const names = ["Select", "List", "Menu", "Tabs", "Tree"] as const;
const contracts = Object.fromEntries(
  names.map((name) => {
    const filename = `npm/fresco/src/components/${name}.ts`;
    const records = componentPropDefaults(
      filename,
      readFileSync(join(root, filename), "utf8"),
      `${name}Props`,
      name,
    );
    for (const record of records)
      assert.equal(
        record.documented,
        record.runtime,
        `${name}.${record.name}: authored implementation contract`,
      );
    return [name, records];
  }),
);
assert.equal(
  Object.values(contracts).reduce((count, records) => count + records.length, 0),
  51,
);
Object.assign(contracts, frescoSfcDefaults());
assert.equal(
  Object.values(contracts).reduce((count, records) => count + records.length, 0),
  127,
);
for (const [name, records] of Object.entries(contracts))
  for (const record of records)
    assert.equal(
      record.documented,
      record.runtime,
      `${name}.${record.name}: authored source contract`,
    );
writeFileSync(join(evidence, "source-contracts.json"), `${JSON.stringify(contracts, null, 2)}\n`);
const consumer = mkdtempSync(
  join(process.env.RUNNER_TEMP ?? tmpdir(), "vize-fresco-doc-consumer-"),
);
assert.ok(relative(root, consumer).startsWith(".."), "Consumer must be outside the checkout");
const receipt: Record<string, unknown> = { schemaVersion: 1, sourceSha, sourceHashes, consumer };
try {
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
  writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
  copyFileSync(join(evidence, "source-contracts.json"), join(consumer, "contracts.json"));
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
      "--target",
      "ES2023",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "--types",
      "node",
      worker,
    ],
    consumer,
  );
  const outcomes = [];
  const executedEntries: Record<string, unknown> = {};
  for (const nodeEnv of ["development", "production"]) {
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
  rmSync(consumer, { recursive: true, force: true });
}
