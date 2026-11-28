/** Qualify exact README modules against a fresh packed Marquette in an external consumer. */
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
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { resolvePnpmPackProvider } from "../../../tools/support/compat/package-managers/pnpm-pack-provider.ts";
import { viteManagedPnpmImage } from "../../../tools/support/compat/package-managers/vite-managed-pnpm.ts";
import { markdownRecipes } from "../../../tools/support/documentation/markdown-recipes.ts";
import { verifyRecipeQuality } from "../../../tools/support/documentation/recipe-quality.ts";

const packageRoot = realpathSync(resolve(import.meta.dirname, ".."));
const root = resolve(packageRoot, "../..");
const require = createRequire(join(packageRoot, "package.json"));
const evidenceRoot = join(root, "target/marquette-docs-evidence");
mkdirSync(evidenceRoot, { recursive: true });
const evidence = mkdtempSync(join(evidenceRoot, "attempt-"));
const receipt: Record<string, unknown> = {
  status: "started",
  evidence,
  githubSha: process.env.GITHUB_SHA ?? null,
};

function hash(filename: string): string {
  return createHash("sha256").update(readFileSync(filename)).digest("hex");
}
function command(
  label: string,
  program: string,
  args: readonly string[],
  cwd = packageRoot,
): string {
  const result = spawnSync(program, [...args], { cwd, encoding: "utf8", timeout: 120_000 });
  writeFileSync(join(evidence, `${label}.stdout.log`), result.stdout ?? "");
  writeFileSync(join(evidence, `${label}.stderr.log`), result.stderr ?? "");
  writeFileSync(
    join(evidence, `${label}.status.json`),
    `${JSON.stringify({ status: result.status, signal: result.signal, error: result.error?.message }, null, 2)}\n`,
  );
  if (result.error) throw result.error;
  assert.equal(result.signal, null, `${label}: signalled child`);
  assert.equal(result.status, 0, `${label}: ${result.stderr}\n${result.stdout}`);
  return result.stdout;
}
function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filename = join(directory, entry.name);
    assert.ok(!entry.isSymbolicLink(), `Linked package artifact: ${filename}`);
    return entry.isDirectory() ? files(filename) : [filename];
  });
}

let allocatedConsumer: string | undefined;
try {
  allocatedConsumer = mkdtempSync(
    join(process.env.RUNNER_TEMP ?? tmpdir(), "vize-marquette-docs-"),
  );
  const consumer = realpathSync(allocatedConsumer);
  receipt.consumer = consumer;
  receipt.node = { version: process.version, executable: process.execPath };
  const location = relative(root, consumer);
  assert.ok(
    isAbsolute(location) || location === ".." || location.startsWith(`..${sep}`),
    "Consumer must be outside the checkout",
  );
  receipt.sourceSha = command("source", "git", ["rev-parse", "HEAD"], root).trim();
  const sourceInputs = [
    "npm/marquette",
    "crates/vize_marquette/schema",
    "tools/support/documentation/markdown-recipes.ts",
    "tools/support/documentation/recipe-quality.ts",
    "tools/support/compat/package-managers/pnpm-pack-provider.ts",
    "tools/support/compat/package-managers/vite-managed-pnpm.ts",
    "tools/config/pkl/package-tasks/npm/marquette/tasks.pkl",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
  ];
  const sourceFiles = command(
    "source-files",
    "git",
    ["ls-files", "-z", "--", ...sourceInputs],
    root,
  )
    .split("\0")
    .filter(Boolean);
  const sourceStatus = command(
    "source-status",
    "git",
    ["status", "--porcelain", "--", ...sourceInputs],
    root,
  ).trim();
  receipt.workingTree = sourceStatus;
  receipt.sourceHashes = Object.fromEntries(
    sourceFiles.map((filename) => [
      filename,
      existsSync(join(root, filename)) ? hash(join(root, filename)) : null,
    ]),
  );
  for (const filename of sourceFiles) {
    if (!existsSync(join(root, filename))) continue;
    const target = join(evidence, "source", filename);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, filename), target);
  }
  assert.equal(sourceStatus, "", "Documentation inputs must match the recorded source revision");
  const recipes = markdownRecipes(readFileSync(join(packageRoot, "README.md"), "utf8"));
  assert.deepEqual(
    recipes.map(({ filename }) => filename),
    [
      "app.marquette.ts",
      "validate.ts",
      "adapter.ts",
      "native-adapter.ts",
      "native-build-profile.ts",
      "native-build-admission.ts",
      "navigation.ts",
      "links.ts",
      "test-run.ts",
    ],
  );
  for (const recipe of recipes) writeFileSync(join(consumer, recipe.filename), recipe.source);
  mkdirSync(join(consumer, "examples"));
  copyFileSync(
    join(packageRoot, "examples/test-run-inputs.ts"),
    join(consumer, "examples/test-run-inputs.ts"),
  );
  writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
  receipt.recipes = recipes.map(({ filename, line }) => ({
    filename,
    line,
    sha256: hash(join(consumer, filename)),
  }));
  await verifyRecipeQuality(
    [
      ...recipes,
      {
        filename: "examples/test-run-inputs.ts",
        line: 1,
        source: readFileSync(join(consumer, "examples/test-run-inputs.ts"), "utf8"),
      },
    ],
    consumer,
    evidence,
  );

  const archiveDirectory = join(evidence, "packs");
  mkdirSync(archiveDirectory);
  let pnpmImage = process.env.npm_execpath;
  if (pnpmImage === undefined) {
    const locator = process.env.VP_CLI_BIN;
    assert.ok(
      locator && isAbsolute(locator),
      "Vite+ must expose its global CLI when no lifecycle provider is present",
    );
    const cli = realpathSync(locator);
    assert.ok(lstatSync(cli).isFile(), "The Vite+ locator must be a physical regular file");
    const cliSha256 = hash(cli);
    receipt.packageManagerLocator = { requested: locator, physical: cli, sha256: cliSha256 };
    const environment: unknown = JSON.parse(
      command("package-manager-environment", cli, ["env", "current", "--json"], root),
    );
    receipt.packageManagerEnvironment = environment;
    assert.equal(hash(cli), cliSha256, "The package-manager locator changed during inspection");
    pnpmImage = viteManagedPnpmImage(root, environment);
  }
  const selection: unknown[] = [];
  receipt.packageManagerSelection = selection;
  const manager = resolvePnpmPackProvider(root, pnpmImage, undefined, (value) =>
    selection.push(value),
  );
  receipt.packageManager = manager.identity;
  command("pack", manager.command, [
    ...manager.prefix,
    "pack",
    "--pack-destination",
    archiveDirectory,
  ]);
  const archives = readdirSync(archiveDirectory).filter((name) => name.endsWith(".tgz"));
  assert.equal(archives.length, 1, "Exactly one current package must be packed");
  const archive = join(archiveDirectory, archives[0]!);
  receipt.archive = { path: archive, sha256: hash(archive) };
  for (const entry of command("archive-files", "tar", ["-tzf", archive]).trim().split("\n"))
    assert.ok(entry.startsWith("package/") && !entry.split("/").includes(".."), entry);
  command("extract", "tar", ["-xzf", archive, "-C", consumer]);
  const modules = join(consumer, "node_modules");
  mkdirSync(join(modules, "@vizejs"), { recursive: true });
  const installed = join(modules, "@vizejs/marquette");
  renameSync(join(consumer, "package"), installed);
  receipt.installed = realpathSync(installed);
  const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8")) as {
    name: string;
    dependencies?: Record<string, string>;
    exports: Record<string, unknown>;
  };
  assert.equal(manifest.name, "@vizejs/marquette");
  assert.deepEqual(
    Object.keys(manifest.dependencies ?? {}),
    [],
    "New runtime dependencies require a real consumer installation",
  );
  const built = files(join(packageRoot, "dist"));
  const installedDist = files(join(installed, "dist"));
  assert.deepEqual(
    installedDist.map((file) => relative(join(installed, "dist"), file)).sort(),
    built.map((file) => relative(join(packageRoot, "dist"), file)).sort(),
  );
  receipt.distHashes = Object.fromEntries(
    built.map((file) => {
      const local = relative(packageRoot, file);
      assert.equal(hash(join(installed, local)), hash(file), `Packed build bytes: ${local}`);
      return [local, hash(file)];
    }),
  );
  receipt.exports = manifest.exports;
  const nodeTypes = dirname(require.resolve("@types/node/package.json"));
  mkdirSync(join(modules, "@types"));
  symlinkSync(
    nodeTypes,
    join(modules, "@types/node"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const compiler = require.resolve("typescript/lib/tsc.js");
  receipt.typeProviders = {
    compiler: {
      manifest: require.resolve("typescript/package.json"),
      manifestSha256: hash(require.resolve("typescript/package.json")),
      shim: { path: compiler, sha256: hash(compiler) },
      implementation: {
        path: join(dirname(compiler), "_tsc.js"),
        sha256: hash(join(dirname(compiler), "_tsc.js")),
      },
    },
    node: {
      manifest: join(nodeTypes, "package.json"),
      sha256: hash(join(nodeTypes, "package.json")),
      entrySha256: hash(join(nodeTypes, "index.d.ts")),
    },
  };
  const compilerFlags = [
    "--ignoreConfig",
    "--noEmit",
    "--strict",
    "--exactOptionalPropertyTypes",
    "--noUncheckedIndexedAccess",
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
  ];
  command(
    "typecheck",
    process.execPath,
    [compiler, ...compilerFlags, ...recipes.map(({ filename }) => filename)],
    consumer,
  );
  for (const recipe of recipes)
    command(
      `execute-${recipe.filename}`,
      process.execPath,
      [join(consumer, recipe.filename)],
      consumer,
    );
  for (const recipe of recipes)
    assert.equal(
      hash(join(consumer, recipe.filename)),
      (receipt.recipes as { filename: string; sha256: string }[]).find(
        ({ filename }) => filename === recipe.filename,
      )?.sha256,
      `Executed source changed: ${recipe.filename}`,
    );
  receipt.status = "passed";
} catch (error: unknown) {
  receipt.status = "failed";
  receipt.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  throw error;
} finally {
  writeFileSync(join(evidence, "receipt.json"), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(`Marquette documentation evidence: ${evidence}`);
  if (allocatedConsumer) rmSync(allocatedConsumer, { recursive: true, force: true });
}
