import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
assert.equal(sha, process.env.SOURCE_SHA);
const files = [
  "Cargo.lock",
  "pnpm-lock.yaml",
  "linter/adapters/eslint/package.json",
  "linter/adapters/eslint/src/index.ts",
  "linter/adapters/eslint/test/consumer.test.mjs",
  "linter/adapters/eslint/test/packed-consumer.ts",
  "linter/adapters/eslint/test/real-projects.ts",
  "linter/adapters/eslint/test/resolve-bridge-provider.ts",
  "linter/adapters/eslint/test/legacy-consumer.ts",
  ".github/workflows/09-eslint-plugin.yml",
  "linter/adapters/oxlint/src/eslint.ts",
  "linter/adapters/oxlint/src/eslint-source.ts",
  "linter/adapters/oxlint/src/native.ts",
  "linter/adapters/oxlint/dist/eslint.mjs",
];
const inputs = Object.fromEntries(
  files.map((file) => {
    const bytes = readFileSync(file);
    return [
      file,
      { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length },
    ];
  }),
);
writeFileSync(
  `${process.env.VIZE_ESLINT_EVIDENCE}/source.json`,
  JSON.stringify({ sha, inputs }, null, 2) + "\n",
);
