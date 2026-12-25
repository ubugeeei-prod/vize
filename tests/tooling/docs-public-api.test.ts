import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  auditSourceDirectory,
  auditSourceGraph,
} from "../../ui/compose/core/src/test-support/api-documentation.ts";
import { uiFamilyCatalog } from "../../ui/ui/src/catalog/family-catalog.ts";

const uiRoot = new URL("../../ui/ui/", import.meta.url);
const repositoryRoot = new URL("../../", import.meta.url);
const frescoRoot = new URL("../../tui/fresco/", import.meta.url);
const frescoManifest = JSON.parse(readFileSync(new URL("package.json", frescoRoot), "utf8")) as {
  exports: Record<string, unknown>;
};
const frescoEntrypoints = Object.keys(frescoManifest.exports).map(
  (subpath) =>
    new URL(subpath === "." ? "src/index.ts" : `src/${subpath.slice(2)}/index.ts`, frescoRoot),
);

const packages = [
  {
    name: "@vizejs/composable",
    source: new URL("../../ui/compose/core/src/", import.meta.url),
  },
  {
    name: "@vizejs/data",
    source: new URL("../../ui/compose/data/src/", import.meta.url),
  },
  {
    name: "@vizejs/router",
    source: new URL("../../ui/compose/router/src/", import.meta.url),
  },
  {
    name: "@vizejs/state",
    source: new URL("../../ui/compose/state/src/", import.meta.url),
  },
  {
    name: "@vizejs/fresco",
    sourceRoot: new URL("src/", frescoRoot),
    minimumDeclarations: 350,
    minimumOptionalMembers: 80,
    entrypoints: frescoEntrypoints,
  },
  {
    name: "@vizejs/devtools",
    source: new URL("../../inspector/devtools/src/", import.meta.url),
  },
  {
    name: "@vizejs/create-fresco",
    source: new URL("../../tui/create/src/", import.meta.url),
  },
  {
    name: "@vizejs/musea-mcp-server",
    sourceRoot: repositoryRoot,
    minimumDeclarations: 2,
    entrypoints: [new URL("gallery/mcp/src/index.ts", repositoryRoot)],
  },
  {
    name: "@vizejs/builder-shared",
    sourceRoot: repositoryRoot,
    minimumDeclarations: 15,
    entrypoints: [
      new URL("builders/shared/mapped-module.ts", repositoryRoot),
      new URL("builders/shared/module-output.ts", repositoryRoot),
      new URL("builders/shared/generated-names.ts", repositoryRoot),
      new URL("builders/shared/native-shape.ts", repositoryRoot),
      new URL("builders/shared/hot-reload.ts", repositoryRoot),
    ],
  },
  {
    name: "@vizejs/fresco-native",
    sourceRoot: new URL("../../tui/native/", import.meta.url),
    minimumDeclarations: 49,
    entrypoints: [new URL("../../tui/native/index.d.ts", import.meta.url)],
  },
  {
    name: "@vizejs/typescript-vue-plugin",
    sourceRoot: new URL("../../typechecker/adapters/typescript-plugin/", import.meta.url),
    minimumDeclarations: 1,
    entrypoints: [
      new URL("../../typechecker/adapters/typescript-plugin/index.d.cts", import.meta.url),
    ],
  },
  {
    name: "@vizejs/unplugin",
    sourceRoot: repositoryRoot,
    minimumDeclarations: 20,
    minimumOptionalMembers: 30,
    entrypoints: [
      new URL("builders/unplugin/src/index.ts", repositoryRoot),
      new URL("builders/unplugin/src/esbuild.ts", repositoryRoot),
      new URL("builders/unplugin/src/bun.ts", repositoryRoot),
      new URL("builders/unplugin/src/bun-preload.ts", repositoryRoot),
      new URL("builders/unplugin/src/bun-serve.ts", repositoryRoot),
      new URL("builders/unplugin/src/rollup.ts", repositoryRoot),
      new URL("builders/unplugin/src/rolldown.ts", repositoryRoot),
      new URL("builders/unplugin/src/webpack.ts", repositoryRoot),
      new URL("builders/unplugin/src/babel.ts", repositoryRoot),
    ],
  },
  {
    name: "eslint-plugin-vize",
    source: new URL("../../linter/adapters/eslint/src/", import.meta.url),
  },
  {
    name: "@vizejs/nuxt-lint-config",
    source: new URL("../../linter/adapters/nuxt-lint-config/src/", import.meta.url),
  },
  {
    name: "@vizejs/parcel-transformer",
    source: new URL("../../builders/parcel/src/", import.meta.url),
  },
  {
    name: "@vizejs/rspack-plugin",
    sourceRoot: repositoryRoot,
    minimumDeclarations: 55,
    minimumOptionalMembers: 41,
    entrypoints: [
      new URL("builders/rspack/src/index.ts", repositoryRoot),
      new URL("builders/rspack/src/loader/index.ts", repositoryRoot),
      new URL("builders/rspack/src/loader/jsx-loader.ts", repositoryRoot),
      new URL("builders/rspack/src/loader/tsrx-loader.ts", repositoryRoot),
      new URL("builders/rspack/src/loader/style-loader.ts", repositoryRoot),
      new URL("builders/rspack/src/loader/scope-loader.ts", repositoryRoot),
      new URL("builders/rspack/src/rsbuild/index.ts", repositoryRoot),
      new URL("builders/rspack/src/rstack/index.ts", repositoryRoot),
    ],
  },
  {
    name: "prettier-plugin-vize",
    source: new URL("../../formatter/adapters/prettier/src/", import.meta.url),
  },
  {
    name: "@vizejs/turbopack-loader",
    source: new URL("../../builders/turbopack/src/", import.meta.url),
  },
  {
    name: "vize",
    source: new URL("../../cli/npm/vize/src/", import.meta.url),
  },
  {
    name: "@vizejs/babel-plugin",
    source: new URL("../../builders/babel/src/", import.meta.url),
  },
  {
    name: "oxlint-plugin-vize",
    sourceRoot: repositoryRoot,
    minimumDeclarations: 20,
    minimumOptionalMembers: 10,
    entrypoints: [
      new URL("linter/adapters/oxlint/src/index.ts", repositoryRoot),
      new URL("linter/adapters/oxlint/src/eslint.ts", repositoryRoot),
    ],
  },
  {
    name: "@vizejs/volar-plugin",
    source: new URL("../../typechecker/adapters/volar/src/", import.meta.url),
  },
  {
    name: "@vizejs/ui",
    sourceRoot: uiRoot,
    minimumDeclarations: 3_000,
    minimumOptionalMembers: 500,
    entrypoints: [
      new URL("src/index.ts", uiRoot),
      ...uiFamilyCatalog.map(({ entryFile }) => new URL(entryFile, uiRoot)),
      new URL("src/families/foundations/theme/theme-scope.ts", uiRoot),
      new URL("src/resolver/resolver.ts", uiRoot),
      new URL("src/families/media/qr-code/qr-code-kanji.ts", uiRoot),
      new URL("src/catalog/family-catalog.ts", uiRoot),
      new URL("src/media/media.ts", uiRoot),
      new URL("src/media/pdf.ts", uiRoot),
      new URL("src/media/media-source.ts", uiRoot),
    ],
  },
  {
    name: "@vizejs/plugin-sdk",
    sourceRoot: new URL("../../linter/plugin-sdk/", import.meta.url),
    minimumDeclarations: 100,
    entrypoints: [
      new URL("../../linter/plugin-sdk/index.d.ts", import.meta.url),
      new URL("../../linter/plugin-sdk/fixes.d.ts", import.meta.url),
      new URL("../../linter/plugin-sdk/sandbox.d.ts", import.meta.url),
      new URL("../../linter/plugin-sdk/visitor.d.ts", import.meta.url),
      new URL("../../linter/plugin-sdk/v2.d.ts", import.meta.url),
      new URL("../../linter/plugin-sdk/testing.d.ts", import.meta.url),
    ],
  },
] as const;

for (const packageContract of packages) {
  void test(`${packageContract.name} documents every public declaration and option default`, () => {
    const audit =
      "entrypoints" in packageContract
        ? auditSourceGraph(packageContract.entrypoints, packageContract.sourceRoot)
        : auditSourceDirectory(packageContract.source);
    assert.ok(
      audit.declarations > 0,
      `${packageContract.name} must expose documented declarations`,
    );
    if ("minimumDeclarations" in packageContract) {
      assert.ok(
        audit.declarations >= packageContract.minimumDeclarations,
        `${packageContract.name} must retain its public export graph`,
      );
    }
    if ("minimumOptionalMembers" in packageContract) {
      assert.ok(
        audit.optionalMembers >= packageContract.minimumOptionalMembers,
        `${packageContract.name} must retain its public option contracts`,
      );
    }
    assert.deepEqual(audit.problems, []);
  });
}
