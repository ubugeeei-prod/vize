/** Independent DOM-property value checks with a separately planted script error. */
import assert from "node:assert/strict";
import { generateScaleProject, PLANT_CODES, type ScaleProject } from "./scale-project-generator.ts";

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
