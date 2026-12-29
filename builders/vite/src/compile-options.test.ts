import assert from "node:assert/strict";

import { buildCompileBatchOptions, buildCompileFileOptions } from "./compile-options.ts";
import { usesIndexedIf } from "../../shared/vapor-runtime.ts";

const fileOptions = buildCompileFileOptions("/src/App.vue", {
  sourceMap: false,
  ssr: false,
  vapor: false,
  whitespace: "preserve",
  experimentalInTagComments: true,
  experimentalPatternedTemplate: true,
  experimentalSelfComponent: true,
  experimentalStrictSlotChildren: true,
  experimentalServerScript: true,
});

assert.equal(fileOptions.experimentalInTagComments, true);
assert.equal(fileOptions.whitespace, "preserve");
assert.equal(fileOptions.experimentalPatternedTemplate, true);
assert.equal(fileOptions.experimentalSelfComponent, true);
assert.equal(fileOptions.experimentalStrictSlotChildren, true);
assert.equal(fileOptions.experimentalServerScript, true);

const batchInput = {
  sourceMap: false,
  ssr: false,
  vapor: false,
  whitespace: "preserve" as const,
  experimentalInTagComments: true,
  experimentalPatternedTemplate: true,
  experimentalSelfComponent: true,
  experimentalStrictSlotChildren: true,
  experimentalServerScript: true,
};
const batchOptions = buildCompileBatchOptions(batchInput);

assert.equal(batchOptions.experimentalInTagComments, true);
assert.equal(batchOptions.whitespace, "preserve");
assert.equal(batchOptions.experimentalPatternedTemplate, true);
assert.equal(batchOptions.experimentalSelfComponent, true);
assert.equal(batchOptions.experimentalStrictSlotChildren, true);
assert.equal(batchOptions.experimentalServerScript, true);
assert.equal(batchOptions.includeSourceMap, false);

// The batch options object is also the pre-compile cache key material, so the
// source-map decision has to be visible in it (#3399).
assert.equal(buildCompileBatchOptions({ ...batchInput, sourceMap: true }).includeSourceMap, true);

const migrationFile = buildCompileFileOptions("/src/Legacy.vue", {
  ...batchInput,
  whitespace: "vue2-line-breaks",
});
const migrationBatch = buildCompileBatchOptions({
  ...batchInput,
  whitespace: "vue2-line-breaks",
});
assert.equal(migrationFile.whitespace, "vue2-line-breaks");
assert.equal(migrationBatch.whitespace, "vue2-line-breaks");

const vue2PreserveFile = buildCompileFileOptions("/src/Legacy.vue", {
  ...batchInput,
  whitespace: "vue2-preserve",
});
const vue2PreserveBatch = buildCompileBatchOptions({
  ...batchInput,
  whitespace: "vue2-preserve",
});
assert.equal(vue2PreserveFile.whitespace, "vue2-preserve");
assert.equal(vue2PreserveBatch.whitespace, "vue2-preserve");

const productionFile = buildCompileFileOptions("/src/App.vue", {
  ...batchInput,
  inlineTemplate: true,
  isProd: true,
});
const productionBatch = buildCompileBatchOptions({
  ...batchInput,
  inlineTemplate: true,
  isProd: true,
});
assert.equal(productionFile.inlineTemplate, true);
assert.equal(productionFile.isProd, true);
assert.equal(productionBatch.inlineTemplate, true);
assert.equal(productionBatch.isProd, true);
assert.equal(fileOptions.inlineTemplate, undefined);
assert.equal(batchOptions.isProd, undefined);
assert.notDeepEqual(
  migrationBatch,
  batchOptions,
  "precompile keys must distinguish migration mode",
);

console.log("vite-plugin-vize compile option tests passed!");

for (const nuxtPageMeta of [true, false]) {
  assert.equal(
    buildCompileFileOptions("Page.vue", { ...batchInput, nuxtPageMeta }).nuxtPageMeta,
    nuxtPageMeta,
  );
  assert.equal(
    buildCompileBatchOptions({ ...batchInput, nuxtPageMeta }).nuxtPageMeta,
    nuxtPageMeta,
  );
}
assert.equal(fileOptions.nuxtPageMeta, undefined);
assert.equal(batchOptions.nuxtPageMeta, undefined);
assert.notDeepEqual(
  buildCompileBatchOptions({ ...batchInput, nuxtPageMeta: true }),
  batchOptions,
  "precompile cache identity must distinguish Nuxt macro extraction",
);

// A version switch invalidates batch output and reaches on-demand compiles too.
for (const vaporIndexedIf of [false, true]) {
  const options = { ...batchInput, vapor: true, vaporIndexedIf };
  assert.equal(buildCompileFileOptions("/src/App.vue", options).vaporIndexedIf, vaporIndexedIf);
  assert.equal(buildCompileBatchOptions(options).vaporIndexedIf, vaporIndexedIf);
}
for (const version of ["3.5.99", "3.6.0-beta.20", "3.6.0-rc.9", "3.6.0-rc.19", "unknown"]) {
  assert.equal(usesIndexedIf(version), false, version);
}
for (const version of ["3.6.0-rc.20", "3.6.0-rc.21", "3.6.0", "3.6.1", "3.7.0", "4.0.0"]) {
  assert.equal(usesIndexedIf(version), true, version);
}
