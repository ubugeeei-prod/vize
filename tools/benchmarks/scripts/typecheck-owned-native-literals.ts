/** Independent DOM-property value checks with a separately planted script error. */
import assert from "node:assert/strict";
import { generateScaleProject, PLANT_CODES, type ScaleProject } from "./scale-project-generator.ts";
import { assertNativeNameProjection, nativeMappingIndex } from "./typecheck-owned-native-names.ts";

import { assertNativeValueProjection } from "./typecheck-native-value-proof.ts";

export function generateNativeLiteralProject(checks: number): ScaleProject {
  assert.ok(Number.isSafeInteger(checks) && checks > 0, "positive native check count");
  const project = generateScaleProject({ sfcs: 1, kind: "giant", giantBlocks: 1 });
  const marker = 'const planted0: number = "native-literal";';
  const source = `<script setup lang="ts">\n${marker}\n</script>\n<template>\n<main>\n${'<video :srcObject.prop="null" />\n'.repeat(checks)}</main>\n</template>\n`;
  project.files.set("src/App.vue", source);
  project.features = checks;
  project.plants = [{ kind: "script", file: "src/App.vue", line: 2, codes: PLANT_CODES.script }];
  return project;
}

/** Complete analytical census: no timing qualifies after dropping a check or mapping. */
export function assertNativeLiteralProjection(
  source: string,
  text: string,
  spans: readonly number[],
  expected: number,
  mappings?: readonly (readonly unknown[])[],
  sdkGlobals?: string,
) {
  assert.equal(Buffer.byteLength(source), source.length, "ASCII source fixture");
  assert.equal(Buffer.byteLength(text), text.length, "ASCII projection fixture");
  const offset = source.indexOf("<template>") + "<template>".length;
  assert.ok(offset >= "<template>".length);
  const sites = [...source.matchAll(/:srcObject\.prop="null"/gu)];
  assert.equal(sites.length, expected);
  const valueIds = sites.map((site) => site.index + ':srcObject.prop="'.length - offset);
  const nameIds = sites.map((site) => site.index + 1 - offset);
  const mapped = new Set(spans);
  const sourceMappings = nativeMappingIndex(mappings);
  assertNativeNameProjection(text, mapped, nameIds, sourceMappings, offset);
  assertNativeValueProjection(text, mapped, valueIds, sourceMappings, offset, sdkGlobals);
  return {
    checkedValues: expected,
    checkedNames: expected,
    mappedValues: expected,
    mappedNames: expected,
    ...(sourceMappings ? { sourceOwnersVerified: expected * 2 } : {}),
  };
}
