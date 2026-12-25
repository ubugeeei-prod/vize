import { readAutomationPrograms } from "./support/automation-source.ts";
import { packageScripts } from "./support/package-task-source.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse, parseAllDocuments } from "yaml";
import { javascriptPackageDirectories } from "../../.x/support/repository-layout.ts";
import {
  extensionReleaseVersion,
  extensionVersion,
} from "../../.x/support/release/extension-version.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectNativeBinaryCatalogPins(workspaceYaml: string): Record<string, string> {
  const pins: Record<string, string> = {};
  let inNativeCatalog = false;

  for (const line of workspaceYaml.split("\n")) {
    if (line === "  native-binaries:") {
      inNativeCatalog = true;
      continue;
    }

    if (inNativeCatalog && /^\S|^  [^\s]/.test(line)) {
      break;
    }

    if (!inNativeCatalog) {
      continue;
    }

    const match = line.match(/^    "(@vizejs\/native-[^"]+)": "([^"]+)"$/);
    if (match) {
      pins[match[1]] = match[2];
    }
  }

  return pins;
}

/** First-party native binaries are age-exempt by one name pattern, never per version. */
function assertNativeAgeExclusion(workspaceYaml: string): void {
  const exclude = (parse(workspaceYaml) as { minimumReleaseAgeExclude?: unknown })
    .minimumReleaseAgeExclude;
  assert.ok(Array.isArray(exclude), "minimumReleaseAgeExclude must be an array");
  const native = (exclude as string[]).filter((entry) => entry.startsWith("@vizejs/native"));
  assert.deepEqual(native, ["@vizejs/native-*"]);
}

function readRepoFile(filePath: string): string {
  return fs.readFileSync(path.join(root, filePath), "utf-8");
}

test("native package catalog pins and generated loader version checks stay aligned", () => {
  const nativePackage = JSON.parse(
    fs.readFileSync(path.join(root, "ffi/node/package.json"), "utf-8"),
  ) as {
    optionalDependencies?: Record<string, string>;
    version?: string;
  };
  assert.ok(nativePackage.version);

  const workspaceYaml = fs.readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf-8");
  const workspacePins = collectNativeBinaryCatalogPins(workspaceYaml);
  const nativeOptionalDependencies = Object.entries(
    nativePackage.optionalDependencies ?? {},
  ).filter(([name]) => name.startsWith("@vizejs/native-"));

  assert.ok(nativeOptionalDependencies.length > 0);
  assert.deepEqual(
    Object.fromEntries(nativeOptionalDependencies),
    Object.fromEntries(
      nativeOptionalDependencies.map(([name]) => [name, "catalog:native-binaries"]),
    ),
  );

  const lockfile = fs.readFileSync(path.join(root, "pnpm-lock.yaml"), "utf-8");
  for (const [name] of nativeOptionalDependencies) {
    const escapedName = escapeRegExp(name);
    const catalogVersion = workspacePins[name];
    assert.ok(catalogVersion, `${name} catalog pin`);
    assert.equal(
      catalogVersion,
      nativePackage.version,
      `${name} catalog pin should match @vizejs/native version`,
    );
    assert.match(
      lockfile,
      new RegExp(`['"]?${escapedName}['"]?:\\n\\s+specifier: ${escapeRegExp(catalogVersion)}\\n`),
      `${name} lockfile catalog specifier should match @vizejs/native version`,
    );
  }
  assertNativeAgeExclusion(workspaceYaml);

  const nativeTargetsLoader = fs.readFileSync(
    path.join(root, "ffi/node/native-targets.js"),
    "utf-8",
  );
  assert.match(
    nativeTargetsLoader,
    /const packageVersion = require\("\.\/package\.json"\)\.version;/,
  );
  assert.match(nativeTargetsLoader, /bindingPackageVersion !== packageVersion/);
  assert.match(nativeTargetsLoader, /expected \$\{packageVersion\} but got/);
  assert.doesNotMatch(nativeTargetsLoader, /bindingPackageVersion !== "[^"]+"/);
  assert.match(nativeTargetsLoader, /execFileSync\("ldd", \["--version"\]/);
  assert.doesNotMatch(nativeTargetsLoader, /execSync\(/);

  const oxlintNativeLoader = fs.readFileSync(
    path.join(root, "linter/adapters/oxlint/src/native.ts"),
    "utf-8",
  );
  assert.match(oxlintNativeLoader, /spawnSync\("ldd", \["--version"\]/);
  assert.doesNotMatch(oxlintNativeLoader, /execSync\(/);
});

test("pkl runtime stays optional for consumers of the vize package", () => {
  const packageJson = JSON.parse(readRepoFile("cli/npm/vize/package.json")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  };

  assert.equal(packageJson.dependencies?.["@pkl-community/pkl"], undefined);
  assert.equal(packageJson.optionalDependencies?.["@pkl-community/pkl"], undefined);
  assert.equal(packageJson.devDependencies?.["@pkl-community/pkl"], "catalog:repo-tooling");
  assert.equal(packageJson.peerDependencies?.["@pkl-community/pkl"], "catalog:repo-tooling");
  assert.deepEqual(packageJson.peerDependenciesMeta?.["@pkl-community/pkl"], {
    optional: true,
  });
});

test("vize package leaves Vue type versions to the consuming project", () => {
  const packageJson = JSON.parse(readRepoFile("cli/npm/vize/package.json")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  };
  const cliEntry = readRepoFile("cli/npm/vize/src/cli.ts");

  assert.equal(packageJson.dependencies?.vue, undefined);
  assert.equal(packageJson.optionalDependencies?.vue, undefined);
  assert.equal(packageJson.devDependencies?.vue, "catalog:vue-stable");
  assert.equal(packageJson.peerDependencies?.vue, ">=2.6.0 || >=3.6.0-0");
  assert.deepEqual(packageJson.peerDependenciesMeta?.vue, {
    optional: true,
  });
  assert.doesNotMatch(cliEntry, /VIZE_VUE_PACKAGE\s*\?\?=/);
  assert.doesNotMatch(cliEntry, /require\.resolve\("vue\/package\.json"\)/);
});

test("setup-await oracle locks the renderer to the same Vue runtime", () => {
  type Lockfile = {
    importers: Record<
      string,
      {
        devDependencies?: Record<string, { specifier: string; version: string }>;
      }
    >;
    snapshots: Record<string, { dependencies?: Record<string, string> }>;
  };

  const lockfile = parseAllDocuments(readRepoFile("pnpm-lock.yaml"))
    .map((document) => document.toJS() as Lockfile)
    .find((document) => document.importers?.tests != null);
  assert.ok(lockfile, "workspace lockfile document");
  const oracle = lockfile.importers["tests/tooling/vue-setup-await-oracle"]?.devDependencies;
  assert.ok(oracle, "dedicated vue-setup-await-oracle importer");
  const vue = oracle.vue;
  const renderer = oracle["@vue/server-renderer"];
  assert.ok(vue, "pinned Vue runtime");
  assert.ok(renderer, "pinned Vue renderer");
  assert.equal(vue.specifier, "3.5.38");
  assert.equal(renderer.specifier, "3.5.38");

  const version = vue.version.match(/^3\.5\.38\((typescript@[^()]+)\)$/u);
  assert.ok(version, "Vue 3.5.38 snapshot with its TypeScript peer");

  const vuePeer = `3.5.38(${version[1]})`;
  const rendererPeer = `3.5.38(vue@${vuePeer})`;
  const rendererSnapshot = `@vue/server-renderer@${rendererPeer}`;
  assert.equal(renderer.version, rendererPeer);
  assert.equal(
    lockfile.snapshots[`vue@${vuePeer}`]?.dependencies?.["@vue/server-renderer"],
    rendererPeer,
  );
  assert.equal(lockfile.snapshots[rendererSnapshot]?.dependencies?.vue, vuePeer);
});

test("musea Nuxt tests the same vue-router major that it declares as a peer", () => {
  const workspaceYaml = readRepoFile("pnpm-workspace.yaml");
  const catalogVersion = workspaceYaml.match(/^\s+vue-router: "([^"]+)"$/m)?.[1];
  assert.ok(catalogVersion, "vue-router catalog pin");

  const packageJson = JSON.parse(readRepoFile("gallery/adapters/nuxt/package.json")) as {
    peerDependencies?: Record<string, string>;
  };
  const peerRange = packageJson.peerDependencies?.["vue-router"];
  assert.ok(peerRange, "vue-router peer range");

  assert.match(catalogVersion, /^4\./);
  assert.match(peerRange, /\^4\./);
});

test("published package manifests declare support metadata", () => {
  const failures: string[] = [];

  for (const packageDir of javascriptPackageDirectories(root)) {
    const packageJsonPath = path.join(root, packageDir, "package.json");

    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8")) as {
      bugs?: { url?: string };
      homepage?: string;
      name?: string;
      private?: boolean;
    };
    // The UI libraries are not published yet.
    if (packageJson.private === true || packageDir.startsWith("ui/lib/")) continue;

    if (packageJson.bugs?.url !== "https://github.com/ubugeeei-prod/vize/issues") {
      failures.push(`${packageJson.name ?? packageDir}: missing canonical bugs.url`);
    }
    if (packageJson.homepage !== "https://github.com/ubugeeei-prod/vize") {
      failures.push(`${packageJson.name ?? packageDir}: missing canonical homepage`);
    }
  }

  assert.deepEqual(failures, []);
});

test("documented install commands point at supported release artifacts", () => {
  const vizeNpmPackage = JSON.parse(readRepoFile("cli/npm/vize/package.json")) as {
    bin?: Record<string, string>;
    publishConfig?: Record<string, string>;
  };
  const vizeCrateToml = readRepoFile("cli/vize/Cargo.toml");
  const releaseWorkflow = readRepoFile(".github/workflows/release.yml");
  const nixPackage = readRepoFile(".x/nix/package.nix");
  const publicDocs = [
    "README.md",
    "docs/content/getting-started.md",
    "docs/content/guide/cli.md",
    "docs/content/guide/static-analysis.md",
    "cli/npm/vize/README.md",
    "cli/vize/README.md",
  ];
  const unsupportedCargoInstallDocs = publicDocs.filter((filePath) =>
    readRepoFile(filePath).includes("cargo install vize"),
  );

  assert.equal(vizeNpmPackage.publishConfig?.access, "public");
  assert.equal(vizeNpmPackage.bin?.vize, "bin/vize");
  assert.match(releaseWorkflow, /cli-artifacts\/\*\.tar\.gz/);
  assert.match(nixPackage, /binaries = \{\n\s*"vize" = "vize";\n\s*\};/);
  assert.match(
    readRepoFile(".x/nix/packages.nix"),
    /apps =\s+lib\.genAttrs[\s\S]*?getExe' vize name/,
  );

  if (/^publish = false$/m.test(vizeCrateToml)) {
    assert.deepEqual(unsupportedCargoInstallDocs, []);
  }
});

test("release contracts run the manifest tests", () => {
  const contracts = parse(readAutomationPrograms(".github/workflows/release-contracts.yml"));
  const steps = contracts.jobs.contracts.steps as Array<{ run?: string }>;
  for (const filename of [
    "tests/tooling/package-manifests.test.ts",
    "tests/tooling/bundler-plugin-manifests.test.ts",
  ]) {
    assert.ok(contracts.on.pull_request.paths.includes(filename));
    assert.ok(
      steps.some((step) => {
        const [command, flag, ...files] = step.run?.trim().split(/\s+/) ?? [];
        return command === "node" && flag === "--test" && files.includes(filename);
      }),
    );
  }
});

test("editor extension manifests keep expected defaults and version alignment", () => {
  const workspaceVersion = fs
    .readFileSync(path.join(root, "Cargo.toml"), "utf-8")
    .match(/^version = "(.+)"$/m)?.[1];
  assert.ok(workspaceVersion);

  const vscodePackage = JSON.parse(
    fs.readFileSync(path.join(root, "language_tools/editors/vscode/package.json"), "utf-8"),
  ) as {
    contributes?: {
      configuration?: {
        properties?: Record<string, { default?: unknown }>;
      };
    };
    devDependencies?: Record<string, string>;
    scripts?: Record<string, string>;
    version?: string;
  };

  assert.equal(vscodePackage.version, extensionVersion(workspaceVersion));
  assert.equal(extensionReleaseVersion(vscodePackage), workspaceVersion);
  assert.equal(
    vscodePackage.contributes?.configuration?.properties?.["vize.enable"]?.default,
    true,
  );
  assert.equal(
    vscodePackage.contributes?.configuration?.properties?.["vize.lint.enable"]?.default,
    true,
  );
  assert.equal(
    vscodePackage.contributes?.configuration?.properties?.["vize.typecheck.enable"]?.default,
    true,
  );
  assert.equal(
    vscodePackage.contributes?.configuration?.properties?.["vize.editor.enable"]?.default,
    true,
  );
  assert.equal(
    vscodePackage.contributes?.configuration?.properties?.["vize.formatting.enable"]?.default,
    false,
  );
  assert.equal(
    packageScripts("language_tools/editors/vscode", vscodePackage.scripts)?.check,
    "tsc --noEmit && vp check src vite.config.ts",
  );
  assert.equal(
    packageScripts("language_tools/editors/vscode", vscodePackage.scripts)?.["check:fix"],
    "vp check --fix src vite.config.ts && tsc --noEmit",
  );

  const zedManifest = fs.readFileSync(
    path.join(root, "language_tools/editors/zed/extension.toml"),
    "utf-8",
  );
  const zedVersion = zedManifest.match(/^version = "(.+)"$/m)?.[1];

  assert.equal(zedVersion, workspaceVersion);
  assert.match(zedManifest, /^\[language_servers\.vize\]$/m);
  assert.match(zedManifest, /^languages = \["Vue.js", "Art Vue"\]$/m);
});

test("workspace package builds do not nest pnpm run commands", () => {
  const museaPackage = JSON.parse(
    fs.readFileSync(path.join(root, "gallery/adapters/vite-plugin/package.json"), "utf-8"),
  ) as {
    scripts?: Record<string, string>;
  };

  assert.equal(
    packageScripts("gallery/adapters/vite-plugin", museaPackage.scripts)?.build,
    "vp pack && node scripts/assert-root-import-graph.ts && vp build --config gallery-vite.config.ts",
  );
  assert.equal(
    packageScripts("gallery/adapters/vite-plugin", museaPackage.scripts)?.dev,
    "vp pack --watch",
  );
  assert.doesNotMatch(
    packageScripts("gallery/adapters/vite-plugin", museaPackage.scripts)?.build ?? "",
    /\bpnpm run\b/,
  );
});

test("vize package delegates rule type generation to the workspace task", () => {
  const vizePackage = JSON.parse(
    fs.readFileSync(path.join(root, "cli/npm/vize/package.json"), "utf-8"),
  ) as {
    engines?: Record<string, string>;
    scripts?: Record<string, string>;
  };

  assert.equal(vizePackage.engines?.node, ">=22");
  assert.equal(
    packageScripts("cli/npm/vize", vizePackage.scripts)?.["generate:rule-types"],
    "vp run --workspace-root generate:rule-types",
  );
  assert.equal(
    packageScripts("cli/npm/vize", vizePackage.scripts)?.build,
    "vp run --workspace-root generate:rule-types && vp pack",
  );
});

test("wasm package publishes the wrapper entrypoint and raw wasm assets", () => {
  const wasmPackage = JSON.parse(
    fs.readFileSync(path.join(root, "ffi/wasm/package.json"), "utf-8"),
  ) as {
    exports?: Record<string, string | Record<string, string>>;
    files?: string[];
    main?: string;
    publishConfig?: Record<string, string>;
    types?: string;
  };

  assert.equal(wasmPackage.publishConfig?.access, "public");
  assert.equal(wasmPackage.main, "./index.js");
  assert.equal(wasmPackage.types, "./index.d.ts");
  assert.deepEqual(wasmPackage.exports?.["."], {
    types: "./index.d.ts",
    import: "./index.js",
    default: "./index.js",
  });
  assert.deepEqual(wasmPackage.exports?.["./vize_vitrine.js"], {
    types: "./vize_vitrine.d.ts",
    import: "./vize_vitrine.js",
    default: "./vize_vitrine.js",
  });
  assert.equal(wasmPackage.exports?.["./vize_vitrine_bg.wasm"], "./vize_vitrine_bg.wasm");

  for (const file of [
    "index.js",
    "index.d.ts",
    "lint-format.d.ts",
    "vize_vitrine.js",
    "vize_vitrine.d.ts",
    "vize_vitrine_bg.wasm",
  ]) {
    assert.ok(wasmPackage.files?.includes(file), `@vizejs/wasm files include ${file}`);
  }
});
test("workspace TypeScript package builds use vp pack", () => {
  const packages = [
    ["tui/fresco", "vp pack", "vp pack --watch"],
    ["gallery/mcp", "vp pack", "vp pack --watch"],
    ["gallery/adapters/nuxt", "vp pack", "vp pack --watch"],
    ["builders/nuxt", "vp pack", "vp pack --watch"],
    ["linter/adapters/oxlint", "vp pack", undefined],
    ["builders/rspack", "vp pack", "vp pack --watch"],
    ["builders/unplugin", "vp pack", "vp pack --watch"],
    ["builders/vite", "vp pack", "vp pack --watch"],
  ] as const;

  for (const [packageDir, buildScript, devScript] of packages) {
    const packageJson = JSON.parse(
      fs.readFileSync(path.join(root, packageDir, "package.json"), "utf-8"),
    ) as {
      scripts?: Record<string, string>;
    };

    assert.equal(packageJson.scripts?.build, buildScript, `${packageDir} build script`);

    if (devScript != null) {
      assert.equal(packageJson.scripts?.dev, devScript, `${packageDir} dev script`);
    }
  }

  const oxlintPackage = JSON.parse(readRepoFile("linter/adapters/oxlint/package.json")) as {
    engines?: Record<string, string>;
    scripts?: Record<string, string>;
  };
  assert.equal(oxlintPackage.engines?.node, "^22 || >= 24");
  assert.equal(
    packageScripts("linter/adapters/oxlint", oxlintPackage.scripts)?.test,
    "vp pack && vp test run src/file-state.test.ts src/batched-rules.test.ts src/script-safe-source.test.ts src/active-rule-collection.test.ts src/v-on-event-options.test.ts src/v-on-event-tuple-options.test.ts src/prop-name-options.test.ts src/component-name-options.test.ts src/option-extensions.test.ts src/block-limit-options.test.ts && node src/test.ts && node src/script-location.test.ts && node src/casing-options.test.ts && node src/router-globals.test.ts && node src/plugin-rules.test.ts && node src/template-style-fixes.test.mjs && node src/html-binding.test.mjs && node --test src/tsrx-transport.test.ts && node --test src/component-name-source.test.ts src/eslint-source.test.ts src/attribute-options.test.ts src/attribute-ignore-tags.test.ts src/cli/files-dotfiles.test.ts src/cli/oxlint.test.ts src/cli/report-format.test.ts src/cli/type-aware-vue.test.ts src/run-scope.test.ts && node src/eslint-acceptance.test.mjs && node src/v-on-event-autofix-host.test.ts && node src/v-on-event-tuple-eslint.test.ts && node src/attribute-eslint.test.ts && node src/prop-name-eslint.test.ts && node src/component-name-eslint.test.ts && node src/attribute-ignore-tags-eslint.test.ts && node src/attribute-ignore-tags-oxlint.test.ts && node --test src/tailwind-rules.test.ts",
  );
  const rootTasks = readRepoFile(".x/config/vite-plus/tasks/build.ts");
  assert.match(rootTasks, /vscodeExtensionPackageBin\("vite-plus", "vp"\)[\s\S]*pack/);
});
