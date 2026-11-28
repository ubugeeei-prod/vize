/** Run the root-owned formatter and linter on exact materialized documentation modules. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { format } from "oxfmt";
import type { MarkdownRecipe } from "./markdown-recipes.ts";

const require = createRequire(import.meta.url);

/** Require canonical formatting and warning-free lint; retain diagnostics before refusing. */
export async function verifyRecipeQuality(
  recipes: readonly MarkdownRecipe[],
  consumer: string,
  evidence: string,
): Promise<void> {
  const formatting = [];
  for (const recipe of recipes) {
    const result = await format(recipe.filename, recipe.source, { quoteProps: "preserve" });
    formatting.push({
      filename: recipe.filename,
      errors: result.errors,
      unchanged: result.code === recipe.source,
    });
  }
  writeFileSync(join(evidence, "format.json"), `${JSON.stringify(formatting, null, 2)}\n`);
  for (const result of formatting) {
    assert.deepEqual(result.errors, [], result.filename);
    assert.equal(result.unchanged, true, `${result.filename}: documentation formatting`);
  }
  const cli = join(dirname(require.resolve("oxlint/package.json")), "bin/oxlint");
  const result = spawnSync(
    process.execPath,
    [cli, "--deny-warnings", ...recipes.map(({ filename }) => join(consumer, filename))],
    {
      cwd: consumer,
      encoding: "utf8",
      timeout: 30_000,
    },
  );
  writeFileSync(join(evidence, "lint.stdout.log"), result.stdout ?? "");
  writeFileSync(join(evidence, "lint.stderr.log"), result.stderr ?? "");
  writeFileSync(
    join(evidence, "quality-providers.json"),
    `${JSON.stringify(
      Object.fromEntries(
        ["oxfmt", "oxlint"].map((name) => {
          const manifest = require.resolve(`${name}/package.json`);
          const bytes = readFileSync(manifest);
          return [
            name,
            {
              manifest,
              version: (JSON.parse(bytes.toString("utf8")) as { version: string }).version,
              sha256: createHash("sha256").update(bytes).digest("hex"),
            },
          ];
        }),
      ),
      null,
      2,
    )}\n`,
  );
  if (result.error) throw result.error;
  assert.equal(result.signal, null, "Documentation lint must not be signalled");
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
}
