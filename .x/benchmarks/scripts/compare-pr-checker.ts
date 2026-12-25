import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { withEmptyUserCache } from "./empty-user-cache.ts";

type CheckerEnvironment = {
  cwd: string;
  path: string;
  checker?: string;
};

/**
 * Prove that a binary type checks before its check lanes are timed.
 *
 * Those lanes accept a non-zero exit, because the corpus may have diagnostics.
 * A binary that cannot find a native checker also exits non-zero, within
 * milliseconds, and would be recorded as a very fast type check. Each binary
 * must therefore report a type error planted in a one-file project.
 */
export function requireWorkingTypeCheck(binary: string, environment: CheckerEnvironment): void {
  if (environment.checker && !existsSync(environment.checker)) {
    throw new Error(`Native checker not found: ${environment.checker}`);
  }
  // Inside the benchmark input, so checker discovery walks the same ancestors
  // as the timed lanes. It is removed before any lane starts.
  const project = mkdtempSync(join(environment.cwd, "vize-planted-type-error-"));
  try {
    const tsconfig = join(project, "tsconfig.json");
    writeFileSync(
      join(project, "Planted.vue"),
      '<script setup lang="ts">\nconst count: number = "planted";\n</script>\n\n<template><p>{{ count }}</p></template>\n',
    );
    writeFileSync(
      tsconfig,
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true, skipLibCheck: true },
        include: ["*.vue"],
      }),
    );
    const result = withEmptyUserCache((cache) =>
      spawnSync(binary, ["check", ".", "--servers", "1", "--tsconfig", tsconfig], {
        cwd: project,
        env: {
          ...process.env,
          NO_COLOR: "1",
          PATH: environment.path,
          ...(environment.checker ? { CORSA_PATH: environment.checker } : {}),
          ...cache,
        },
        encoding: "utf8",
      }),
    );
    if (result.error) {
      throw result.error;
    }
    const output = `${result.stdout}\n${result.stderr}`;
    if (!output.includes("TS2322")) {
      throw new Error(
        `${binary} did not report the planted type error, so its type-check time would be meaningless (exit ${result.status}):\n${output.trim()}`,
      );
    }
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}
