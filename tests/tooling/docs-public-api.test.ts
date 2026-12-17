import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  auditSourceDirectory,
  auditSourceGraph,
} from "../../npm/compose/core/src/test-support/api-documentation.ts";
import { uiFamilyCatalog } from "../../npm/ui/src/catalog/family-catalog.ts";

const uiRoot = new URL("../../npm/ui/", import.meta.url);
const npmRoot = new URL("../../npm/", import.meta.url);
const frescoRoot = new URL("../../npm/fresco/", import.meta.url);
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
    source: new URL("../../npm/compose/core/src/", import.meta.url),
  },
  {
    name: "@vizejs/data",
    source: new URL("../../npm/compose/data/src/", import.meta.url),
  },
  {
    name: "@vizejs/router",
    source: new URL("../../npm/compose/router/src/", import.meta.url),
  },
  {
    name: "@vizejs/state",
    source: new URL("../../npm/compose/state/src/", import.meta.url),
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
    source: new URL("../../npm/devtools/src/", import.meta.url),
  },
  {
    name: "@vizejs/create-fresco",
    source: new URL("../../npm/create-fresco/src/", import.meta.url),
  },
  {
    name: "@vizejs/musea-mcp-server",
    sourceRoot: npmRoot,
    minimumDeclarations: 2,
    entrypoints: [new URL("mcp-musea/src/index.ts", npmRoot)],
  },
  {
    name: "@vizejs/builder-shared",
    sourceRoot: npmRoot,
    minimumDeclarations: 15,
    entrypoints: [
      new URL("builder/shared/mapped-module.ts", npmRoot),
      new URL("builder/shared/module-output.ts", npmRoot),
      new URL("builder/shared/generated-names.ts", npmRoot),
      new URL("builder/shared/native-shape.ts", npmRoot),
      new URL("builder/shared/hot-reload.ts", npmRoot),
    ],
  },
  {
    name: "@vizejs/fresco-native",
    sourceRoot: new URL("../../npm/fresco-native/", import.meta.url),
    minimumDeclarations: 49,
    entrypoints: [new URL("../../npm/fresco-native/index.d.ts", import.meta.url)],
  },
  {
    name: "@vizejs/typescript-vue-plugin",
    sourceRoot: new URL("../../npm/typescript-plugin/", import.meta.url),
    minimumDeclarations: 1,
    entrypoints: [new URL("../../npm/typescript-plugin/index.d.cts", import.meta.url)],
  },
  {
    name: "@vizejs/unplugin",
    sourceRoot: npmRoot,
    minimumDeclarations: 20,
    minimumOptionalMembers: 30,
    entrypoints: [
      new URL("builder/unplugin/src/index.ts", npmRoot),
      new URL("builder/unplugin/src/esbuild.ts", npmRoot),
      new URL("builder/unplugin/src/bun.ts", npmRoot),
      new URL("builder/unplugin/src/bun-preload.ts", npmRoot),
      new URL("builder/unplugin/src/bun-serve.ts", npmRoot),
      new URL("builder/unplugin/src/rollup.ts", npmRoot),
      new URL("builder/unplugin/src/rolldown.ts", npmRoot),
      new URL("builder/unplugin/src/webpack.ts", npmRoot),
      new URL("builder/unplugin/src/babel.ts", npmRoot),
    ],
  },
  {
    name: "eslint-plugin-vize",
    source: new URL("../../npm/linter/eslint/src/", import.meta.url),
  },
  {
    name: "@vizejs/nuxt-lint-config",
    source: new URL("../../npm/framework/nuxt-lint-config/src/", import.meta.url),
  },
  {
    name: "@vizejs/parcel-transformer",
    source: new URL("../../npm/builder/parcel/src/", import.meta.url),
  },
  {
    name: "@vizejs/rspack-plugin",
    sourceRoot: npmRoot,
    minimumDeclarations: 55,
    minimumOptionalMembers: 41,
    entrypoints: [
      new URL("builder/rspack/src/index.ts", npmRoot),
      new URL("builder/rspack/src/loader/index.ts", npmRoot),
      new URL("builder/rspack/src/loader/jsx-loader.ts", npmRoot),
      new URL("builder/rspack/src/loader/tsrx-loader.ts", npmRoot),
      new URL("builder/rspack/src/loader/style-loader.ts", npmRoot),
      new URL("builder/rspack/src/loader/scope-loader.ts", npmRoot),
      new URL("builder/rspack/src/rsbuild/index.ts", npmRoot),
      new URL("builder/rspack/src/rstack/index.ts", npmRoot),
    ],
  },
  {
    name: "prettier-plugin-vize",
    source: new URL("../../npm/formatter/prettier/src/", import.meta.url),
  },
  {
    name: "@vizejs/turbopack-loader",
    source: new URL("../../npm/builder/turbopack/src/", import.meta.url),
  },
  {
    name: "vize",
    source: new URL("../../npm/cli/src/", import.meta.url),
  },
  {
    name: "@vizejs/babel-plugin",
    source: new URL("../../npm/builder/babel/src/", import.meta.url),
  },
  {
    name: "oxlint-plugin-vize",
    sourceRoot: npmRoot,
    minimumDeclarations: 20,
    minimumOptionalMembers: 10,
    entrypoints: [
      new URL("linter/oxlint/src/index.ts", npmRoot),
      new URL("linter/oxlint/src/eslint.ts", npmRoot),
    ],
  },
  {
    name: "@vizejs/volar-plugin",
    source: new URL("../../npm/volar/src/", import.meta.url),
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
    sourceRoot: new URL("../../npm/plugin-sdk/", import.meta.url),
    minimumDeclarations: 100,
    entrypoints: [
      new URL("../../npm/plugin-sdk/index.d.ts", import.meta.url),
      new URL("../../npm/plugin-sdk/fixes.d.ts", import.meta.url),
      new URL("../../npm/plugin-sdk/sandbox.d.ts", import.meta.url),
      new URL("../../npm/plugin-sdk/visitor.d.ts", import.meta.url),
      new URL("../../npm/plugin-sdk/v2.d.ts", import.meta.url),
      new URL("../../npm/plugin-sdk/testing.d.ts", import.meta.url),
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
