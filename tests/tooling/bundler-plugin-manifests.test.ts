import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { toolingProgram } from "./support/program-path.ts";
import YAML from "yaml";
import { javascriptPackageDirectories } from "../../tools/support/repository-layout.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const tsdownRequire = createRequire(require.resolve("tsdown/package.json"));

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return;
  }

  if (value != null && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
}

function isEsmPackPackage(packageDir: string): boolean {
  const configPath = path.join(packageDir, "vite.config.ts");
  if (!fs.existsSync(configPath)) return false;

  const config = fs.readFileSync(configPath, "utf-8");
  return config.includes('format: "esm"') && config.includes("pack:");
}

function readRepoFile(filePath: string): string {
  return fs.readFileSync(path.join(root, filePath), "utf-8");
}

interface ExportEntry {
  default?: string;
  import?: string;
  require?: string;
  types?: string;
}

interface BundlerPluginManifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  engines?: Record<string, string>;
  exports?: Record<string, ExportEntry | string>;
  name?: string;
  peerDependencies?: Record<string, string>;
}

function readManifest(packageDir: string): BundlerPluginManifest {
  return JSON.parse(
    fs.readFileSync(path.join(root, packageDir, "package.json"), "utf-8"),
  ) as BundlerPluginManifest;
}

function readWorkspaceYaml(): string {
  return fs.readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf-8");
}

function catalogPin(workspaceYaml: string, catalog: string, name: string): string | undefined {
  const workspace = YAML.parse(workspaceYaml) as {
    catalogs?: Record<string, Record<string, string | number>>;
  };
  const pin = workspace.catalogs?.[catalog]?.[name];
  return pin == null ? undefined : String(pin);
}

function leadingMajor(pin: string): number {
  const match = pin.match(/(\d+)\./);
  assert.ok(match, `expected a leading major number in catalog pin "${pin}"`);
  return Number(match[1]);
}

test("Musea Nuxt exposes one runtime subpath under its public package identity", () => {
  const manifest = readManifest("npm/framework/musea-nuxt");
  assert.equal(manifest.name, "@vizejs/musea-nuxt");
  assert.deepEqual(manifest.exports, {
    ".": { import: "./dist/index.mjs", types: "./dist/index.d.mts" },
    "./auto-imports": {
      import: "./dist/auto-imports.mjs",
      types: "./dist/auto-imports.d.mts",
    },
  });
  const owner = path.join(root, "npm/framework/musea-nuxt");
  // Node resolves the actual authored package's self-reference, even before build.
  // Artifact existence and all shared state are checked by the packed consumer.
  const resolved = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--experimental-import-meta-resolve",
        toolingProgram("runtime/resolve-musea-exports.js"),
        pathToFileURL(path.join(owner, "package.json")).href,
      ],
      { cwd: owner, encoding: "utf8" },
    ),
  ) as string[];
  assert.deepEqual(resolved, [
    pathToFileURL(path.join(owner, "dist/index.mjs")).href,
    pathToFileURL(path.join(owner, "dist/auto-imports.mjs")).href,
  ]);
});

test("@vizejs/unplugin exposes per-bundler subpath entries with jiti-safe webpack", () => {
  const manifest = readManifest("npm/builder/unplugin");
  assert.equal(manifest.name, "@vizejs/unplugin");

  for (const subpath of [
    "./esbuild",
    "./bun",
    "./bun/preload",
    "./bun/serve",
    "./rollup",
    "./rolldown",
    "./webpack",
    "./babel",
  ]) {
    const entry = manifest.exports?.[subpath];
    assert.ok(entry, `missing export subpath ${subpath}`);
    assert.equal(typeof entry, "object", `export subpath ${subpath} must be a conditions object`);

    const conditions = entry as ExportEntry;
    if (subpath === "./webpack") {
      assert.ok(
        conditions.import?.endsWith(".cjs"),
        `${subpath} import should point at a .cjs file for Nuxt 2 jiti, got ${conditions.import}`,
      );
      assert.ok(
        conditions.default?.endsWith(".cjs"),
        `${subpath} default should point at a .cjs file for Nuxt 2 jiti, got ${conditions.default}`,
      );
    } else {
      assert.ok(
        conditions.import?.endsWith(".mjs"),
        `${subpath} import should point at a .mjs file, got ${conditions.import}`,
      );
    }
    assert.ok(
      conditions.types?.endsWith(".d.mts"),
      `${subpath} types should point at a .d.mts file, got ${conditions.types}`,
    );
    if (subpath === "./webpack") {
      assert.ok(
        conditions.require?.endsWith(".cjs"),
        `${subpath} require should point at a .cjs file, got ${conditions.require}`,
      );
    }
  }
});

test("@vizejs/unplugin declares the webpack peer range and the workspace pins webpack 5.x", () => {
  const manifest = readManifest("npm/builder/unplugin");
  assert.equal(manifest.peerDependencies?.webpack, "^4.46.0 || ^5.0.0");

  const webpackPin = catalogPin(readWorkspaceYaml(), "bundlers", "webpack");
  assert.ok(webpackPin, "webpack catalog pin (bundlers)");
  assert.equal(leadingMajor(webpackPin), 5, `webpack catalog pin ${webpackPin} should be 5.x`);
});

test("@vizejs/rspack-plugin peer range matches the catalog @rspack/core major", () => {
  const manifest = readManifest("npm/builder/rspack");
  assert.equal(manifest.name, "@vizejs/rspack-plugin");
  assert.equal(manifest.peerDependencies?.["@rspack/core"], "^1.0.0 || ^2.0.0");

  const rspackPin = catalogPin(readWorkspaceYaml(), "bundlers", "@rspack/core");
  assert.ok(rspackPin, "@rspack/core catalog pin (bundlers)");
  const major = leadingMajor(rspackPin);
  assert.ok(
    major === 1 || major === 2,
    `@rspack/core catalog pin ${rspackPin} major ${major} should be 1 or 2`,
  );
});

test("Vite integrations accept Nuxt 3.19's Vite 7.3 range and Vite 8", () => {
  for (const packageDir of [
    "npm/builder/vite",
    "npm/builder/vite-musea",
    "npm/framework/musea-nuxt",
    "npm/framework/nuxt",
  ]) {
    const manifest = readManifest(packageDir);
    assert.equal(
      manifest.peerDependencies?.vite,
      "^7.3.0 || ^8.0.0",
      `${manifest.name ?? packageDir} vite peer range`,
    );
  }

  const vitePin = catalogPin(readWorkspaceYaml(), "vite-stack", "vite");
  assert.ok(vitePin, "vite catalog pin (vite-stack)");
  assert.ok(
    vitePin.startsWith("npm:@voidzero-dev/vite-plus-core@"),
    `vite catalog pin should alias the VoidZero proxy, got ${vitePin}`,
  );
});

test("@vizejs/vite-plugin does not import Vite 8-only parser APIs", () => {
  const manifest = readManifest("npm/builder/vite");
  const moduleOutput = fs.readFileSync(
    path.join(root, "npm/builder/vite/src/utils/module-output.ts"),
    "utf-8",
  );

  // The native compiler reports every module's shape, so the plugin parses
  // no emitted JavaScript at runtime, with Vite's parser or any other.
  assert.equal(manifest.dependencies?.["oxc-parser"], undefined);
  assert.equal(manifest.devDependencies?.["oxc-parser"], "catalog:oxc");
  assert.doesNotMatch(moduleOutput, /from ["'](?:vite|oxc-parser)["']/);
});

test("all three bundler-plugin packages require Node >= 22", () => {
  for (const packageDir of ["npm/builder/unplugin", "npm/builder/rspack", "npm/builder/vite"]) {
    const manifest = readManifest(packageDir);
    const nodeEngine = manifest.engines?.node;
    assert.ok(nodeEngine, `${packageDir} engines.node`);
    assert.match(
      nodeEngine,
      /22/,
      `${packageDir} engines.node ${nodeEngine} should reference Node 22`,
    );
    assert.match(
      nodeEngine,
      /^>=?\s*22/,
      `${packageDir} engines.node ${nodeEngine} should be a >= form`,
    );
  }
});

test("esm packed npm manifests point at mjs and d.mts outputs", () => {
  const failures: string[] = [];

  for (const directory of javascriptPackageDirectories(root)) {
    const packageDir = path.join(root, directory);
    if (!isEsmPackPackage(packageDir)) continue;

    const packageJsonPath = path.join(packageDir, "package.json");
    if (!fs.existsSync(packageJsonPath)) continue;

    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8")) as {
      bin?: unknown;
      exports?: unknown;
      main?: unknown;
      name?: string;
      types?: unknown;
    };

    const publishedPaths: string[] = [];
    collectStrings(packageJson.main, publishedPaths);
    collectStrings(packageJson.types, publishedPaths);
    collectStrings(packageJson.bin, publishedPaths);
    collectStrings(packageJson.exports, publishedPaths);

    for (const publishedPath of publishedPaths) {
      if (!publishedPath.includes("dist/")) continue;

      if (publishedPath.endsWith(".js") || publishedPath.endsWith(".d.ts")) {
        failures.push(`${packageJson.name ?? directory}: ${publishedPath}`);
      }
    }
  }

  assert.deepEqual(failures, []);
});

test("vite plugin publishes TypeScript client types for Vue imports", () => {
  const packageJson = JSON.parse(readRepoFile("npm/builder/vite/package.json")) as {
    exports?: Record<string, { import?: string; types?: string }>;
    files?: string[];
    types?: string;
  };
  const typeEntry = readRepoFile("npm/builder/vite/index.d.mts");
  const clientTypes = readRepoFile("npm/builder/vite/client.d.ts");
  const files = packageJson.files ?? [];
  assert.equal(packageJson.types, "./index.d.mts");
  assert.deepEqual(packageJson.exports?.["."], {
    types: "./index.d.mts",
    import: "./dist/index.mjs",
    default: "./dist/index.mjs",
  });
  assert.ok(files.includes("client.d.ts") && files.includes("index.d.mts"));
  assert.match(typeEntry, /import "\.\/client\.d\.ts"/);
  assert.match(typeEntry, /from "\.\/dist\/index\.mjs"/);
  assert.match(clientTypes, /declare module "\*\.vue"/);
});

test("vite plugin type entry resolves direct Vue imports", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-vite-plugin-types-"));
  try {
    const pluginDir = path.join(tempDir, "node_modules", "@vizejs", "vite-plugin");
    const vueDir = path.join(tempDir, "node_modules", "vue");
    const srcDir = path.join(tempDir, "src");
    fs.mkdirSync(path.join(pluginDir, "dist"), { recursive: true });
    fs.mkdirSync(vueDir, { recursive: true });
    fs.mkdirSync(srcDir, { recursive: true });

    for (const file of ["package.json", "index.d.mts", "client.d.ts"]) {
      fs.copyFileSync(path.join(root, "npm/builder/vite", file), path.join(pluginDir, file));
    }

    fs.writeFileSync(path.join(pluginDir, "dist", "index.mjs"), "\n");
    fs.writeFileSync(
      path.join(pluginDir, "dist", "index.d.mts"),
      "declare const vize: () => unknown;\nexport { vize as default, vize };\n",
    );
    fs.writeFileSync(path.join(vueDir, "package.json"), '{"name":"vue","types":"./index.d.ts"}\n');
    fs.writeFileSync(
      path.join(vueDir, "index.d.ts"),
      "export type DefineComponent<P = {}, B = {}, D = any> = { __props?: P; __bindings?: B; __data?: D };\n",
    );
    fs.writeFileSync(
      path.join(tempDir, "tsconfig.json"),
      JSON.stringify(
        {
          compilerOptions: {
            module: "ESNext",
            moduleResolution: "Bundler",
            strict: true,
            target: "ES2022",
            types: ["@vizejs/vite-plugin"],
          },
          include: ["src"],
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(path.join(srcDir, "App.vue"), "<template />\n");
    fs.writeFileSync(path.join(srcDir, "main.ts"), 'import App from "./App.vue";\nApp;\n');

    const result = spawnSync(
      process.execPath,
      [tsdownRequire.resolve("typescript/bin/tsc"), "-p", tempDir, "--noEmit", "--pretty", "false"],
      {
        encoding: "utf8",
      },
    );

    assert.equal(
      result.status,
      0,
      `${result.error?.message ?? ""}\n${result.stderr}\n${result.stdout}`.trim(),
    );
  } finally {
    fs.rmSync(tempDir, { force: true, recursive: true });
  }
});
