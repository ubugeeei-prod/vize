/** Independent DOM-property value checks with a separately planted script error. */
import assert from "node:assert/strict";
import { generateScaleProject, PLANT_CODES, type ScaleProject } from "./scale-project-generator.ts";
import {
  assertNativeNameProjection,
  nativeMappingIndex,
  assertNativeSourceMapping,
} from "./typecheck-owned-native-names.ts";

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
) {
  assert.equal(Buffer.byteLength(source), source.length, "ASCII source fixture");
  assert.equal(Buffer.byteLength(text), text.length, "ASCII projection fixture");
  const offset = source.indexOf("<template>") + "<template>".length;
  assert.ok(offset >= "<template>".length);
  const sites = [...source.matchAll(/:srcObject\.prop="null"/gu)];
  assert.equal(sites.length, expected);
  const values = [
    ...text.matchAll(/^[ \t]*const __vize_native_prop_check_(\d+): (.+) = \(null\);[ \t]*$/gm),
  ];
  const valueTypes = new Set([
    '(HTMLElementTagNameMap extends { "video": infer __E } ? "srcObject" extends keyof __E ? __E["srcObject"] : unknown : unknown)',
    '$DomElementProp<HTMLElementTagNameMap, "video", "srcObject">',
  ]);
  const valueIds = sites.map((site) => site.index + ':srcObject.prop="'.length - offset);
  const nameIds = sites.map((site) => site.index + 1 - offset);
  assert.deepEqual(
    values.map((row) => Number(row[1])),
    valueIds,
    "every authored value is checked once in order",
  );
  const mapped = new Set(spans);
  const sourceMappings = nativeMappingIndex(mappings);
  assertNativeNameProjection(text, mapped, nameIds, sourceMappings, offset);
  for (const [index, row] of values.entries()) {
    assert.ok(valueTypes.has(row[2]!), "value target was widened or changed");
    assert.ok(mapped.has(row.index + row[0].lastIndexOf("null")), "unmapped native value");
    if (sourceMappings)
      assertNativeSourceMapping(
        sourceMappings,
        row.index + row[0].lastIndexOf("null"),
        offset + valueIds[index]!,
        4,
      );
  }
  const valueReads = [
    ...text.matchAll(/^[ \t]*(?:void )?__vize_native_prop_check_(\d+);(?: \/\/ VBind)?[ \t]*$/gm),
  ];
  assert.deepEqual(
    valueReads.map((row) => Number(row[1])),
    valueIds,
    "complete value reads",
  );
  return {
    checkedValues: expected,
    checkedNames: expected,
    mappedValues: expected,
    mappedNames: expected,
    ...(sourceMappings ? { sourceOwnersVerified: expected * 2 } : {}),
  };
}
