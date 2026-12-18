import assert from "node:assert/strict";
import * as path from "node:path";

import { npmxGeneratorTaskArgs } from "./app-fixture-runtime.ts";
import { walkFiles } from "./nuxt-check-source.ts";

/** These are the pinned npmX postinstall's generators, without its source rewrite. */
export function prepareNuxtPrerequisites(
  name: string,
  postinstall: unknown,
  command: (args: string[], timeout: number) => void,
): void {
  if (name !== "npmx.dev") return;
  for (const task of npmxPrerequisiteTasks(postinstall)) {
    command(npmxGeneratorTaskArgs(task), 120_000);
  }
}

export function npmxPrerequisiteTasks(postinstall: unknown) {
  const tasks = ["generate:lexicons", "generate:sprite"] as const;
  assert.equal(typeof postinstall, "string", "npmX must retain its authored postinstall");
  for (const task of tasks) {
    assert.ok(
      (postinstall as string).includes(`vp run ${task}`),
      `npmX no longer authors the ${task} prerequisite`,
    );
  }
  return tasks;
}

export function retainNuxtPrerequisites(
  name: string,
  cwd: string,
  retain: (file: string, role: string) => void,
): void {
  if (name !== "npmx.dev") return;
  walkFiles(path.join(cwd, "shared/types/lexicons"), (file) =>
    retain(file, "generated-provider-prerequisite"),
  );
  for (const publicDir of ["public", "public-dev", "public-staging"]) {
    retain(path.join(cwd, publicDir, "file-tree-sprite.svg"), "generated-provider-prerequisite");
  }
}
