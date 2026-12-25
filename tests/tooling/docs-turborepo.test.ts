import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import { renderJsonValue } from "../../cli/npm/vize/src/init/jsonc.ts";
import {
  TURBO_HASHED_ENV,
  TURBO_PASS_THROUGH_ENV,
  turboTaskDefinitions,
  type TurboEnvironmentVariable,
} from "../../cli/npm/vize/src/init/turbo-tasks.ts";

const root = resolve(import.meta.dirname, "../..");
const pages = ["docs/content/guide/turborepo.md", "docs/content/ja/guide/turborepo.md"] as const;

function read(path: string): string {
  return readFileSync(resolve(root, path), "utf8");
}

/** Name and task cells of the table between the given markers. */
function tableRows(source: string, marker: string): string[][] {
  const start = source.indexOf(`<!-- turbo-env:${marker}:start -->`);
  const end = source.indexOf(`<!-- turbo-env:${marker}:end -->`);
  assert.ok(start >= 0 && end > start, `${marker} table markers`);
  return source
    .slice(start, end)
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) =>
      line
        .split("|")
        .slice(1, 3)
        .map((cell) => cell.trim()),
    );
}

function expectedRows(variables: readonly TurboEnvironmentVariable[]): string[][] {
  return variables.map((variable) => [
    `\`${variable.name}\``,
    variable.tasks.map((task) => `\`${task}\``).join(", "),
  ]);
}

test("the Turborepo guide shows the exact turbo.json vize init writes", () => {
  const expected = `\`\`\`json\n${renderJsonValue(
    { $schema: "https://turborepo.dev/schema.json", tasks: turboTaskDefinitions() },
    "  ",
    0,
  )}\n\`\`\``;
  for (const page of pages) {
    assert.ok(read(page).includes(expected), `${page} embeds the generated turbo.json`);
  }
});

test("the Turborepo environment tables list exactly the variables init declares", () => {
  for (const page of pages) {
    const source = read(page);
    assert.deepEqual(tableRows(source, "hashed"), expectedRows(TURBO_HASHED_ENV), page);
    assert.deepEqual(tableRows(source, "pass-through"), expectedRows(TURBO_PASS_THROUGH_ENV), page);
  }
});

test("variables Turborepo always passes are not declared again", () => {
  const builtIn = [
    "PATH",
    "HOME",
    "TMPDIR",
    "LOCALAPPDATA",
    "NODE_OPTIONS",
    "NO_COLOR",
    "FORCE_COLOR",
  ];
  const declared = [...TURBO_HASHED_ENV, ...TURBO_PASS_THROUGH_ENV].map(({ name }) => name);
  assert.deepEqual(
    declared.filter((name) => builtIn.includes(name)),
    [],
  );
  assert.equal(new Set(declared).size, declared.length, "each variable is declared once");
});

test("init's flag table and the Turborepo guide link each other", () => {
  assert.match(read("docs/content/guide/init.md"), /\| `--turbo` \/ `--no-turbo` /u);
  assert.match(read("docs/content/ja/guide/init.md"), /\| `--turbo`／`--no-turbo` /u);
  for (const page of ["docs/content/guide/init.md", "docs/content/ja/guide/init.md"]) {
    assert.ok(read(page).includes("(./turborepo.md)"), page);
  }
});
