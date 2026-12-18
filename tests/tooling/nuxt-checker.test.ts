import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { resolveNuxtChecker } from "../_helpers/nuxt-checker.ts";

test("an explicit Nuxt checker path remains optional and takes precedence", () => {
  const override = path.resolve("checker with spaces");
  assert.equal(resolveNuxtChecker(override, "freebsd", "x64"), override);
  assert.throws(() => resolveNuxtChecker("", "freebsd", "x64"), /set CORSA_BIN explicitly/);
});

test("the Nuxt lane pins one native checker version across supported platforms", () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
  const pins = Object.fromEntries(
    Object.entries(read("../package.json").optionalDependencies).filter(([name]) =>
      name.startsWith("nuxt-checker-"),
    ),
  );
  const targets = [
    "darwin-arm64",
    "darwin-x64",
    "linux-arm64",
    "linux-x64",
    "win32-arm64",
    "win32-x64",
  ];
  assert.deepEqual(
    pins,
    Object.fromEntries(
      targets.map((target) => [
        `nuxt-checker-${target}`,
        `npm:@typescript/typescript-${target}@7.1.2`,
      ]),
    ),
  );
});

test(
  "the installed native checker resolves and reports the pinned version",
  { skip: !/^(?:darwin|linux|win32)-(?:arm64|x64)$/u.test(`${process.platform}-${process.arch}`) },
  () => {
    const version = execFileSync(resolveNuxtChecker(""), ["--version"], {
      encoding: "utf8",
      timeout: 5_000,
    });
    assert.equal(version.trim(), "Version 7.1.2");
  },
);
