/** Repeated component contracts expose work that grows with generated helper uses. */
import assert from "node:assert/strict";
import { generateScaleProject, PLANT_CODES, type ScaleProject } from "./scale-project-generator.ts";

export function generateComponentInputProject(checks: number): ScaleProject {
  assert.ok(Number.isSafeInteger(checks) && checks > 0, "positive component check count");
  const project = generateScaleProject({ sfcs: 1, kind: "giant", giantBlocks: 1 });
  const marker = 'const planted0: number = "component-input";';
  const aliases = Array.from({ length: checks }, (_, index) => `const Child${index} = Child`).join(
    "\n",
  );
  const uses = Array.from(
    { length: checks },
    (_, index) => `<Child${index} :value="value" @change="accept" />`,
  ).join("\n");
  project.files.set(
    "src/App.vue",
    `<script setup lang="ts">\n${marker}\nimport Child from './Child.vue'\n${aliases}\nconst value = 1\nfunction accept(value: number): void { void value }\n</script>\n<template>\n<main>\n${uses}\n</main>\n</template>\n`,
  );
  project.files.set(
    "src/Child.vue",
    '<script setup lang="ts">\ndefineProps<{ value: number }>()\ndefineEmits<{ change: [value: number] }>()\n</script>\n<template><div /></template>\n',
  );
  project.sfcs = 2;
  project.features = checks;
  project.plants = [{ kind: "script", file: "src/App.vue", line: 2, codes: PLANT_CODES.script }];
  return project;
}
