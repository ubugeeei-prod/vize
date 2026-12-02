import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import {
  importedDeclarationMembership,
  ownedNuxtImportDeclarations,
} from "../../tools/support/compat/nuxt/javascript-workspace-owned-imports.ts";
import type { DeclarationParser } from "../../tools/support/compat/nuxt/javascript-workspace-owned-imports.ts";

const ts = createRequire(new URL("../package.json", import.meta.url))(
  "typescript",
) as DeclarationParser;
function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nuxt-owned-imports-")));
  const write = (name: string, text: string) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  write(
    ".nuxt/nuxt.d.ts",
    '/// <reference path="types/builder-env.d.ts" />\n/// <reference path="imports.d.ts" />\nexport {};\n',
  );
  write(".nuxt/types/builder-env.d.ts", 'import "vite/client";\n');
  write(".nuxt/imports.d.ts", 'export * from "vite/client";\n');
  write(".nuxt/types/unowned.d.ts", 'import "unowned/must-not-be-resolved";\n');
  write(
    "vendor/client.d.ts",
    "interface ImportMeta { glob(pattern: string): Record<string, unknown> }\n",
  );
  const options = { paths: { "vite/client": [path.join(root, "vendor/client.d.ts")] } };
  return { root, write, options };
}

test("selected Nuxt reference imports are owned while hidden siblings and other programs remain excluded", () => {
  const { root, write, options } = fixture();
  try {
    const graph = ownedNuxtImportDeclarations(ts, root, [".nuxt/nuxt.d.ts"], options);
    assert.deepEqual(
      graph.map((row) => ({
        file: path.relative(root, row.file),
        imports: row.imports.map((item) => ({
          specifier: item.specifier,
          target: path.relative(root, item.target),
        })),
      })),
      [
        {
          file: path.join(".nuxt/types/builder-env.d.ts"),
          imports: [{ specifier: "vite/client", target: path.join("vendor/client.d.ts") }],
        },
      ],
    );
    assert.deepEqual(ownedNuxtImportDeclarations(ts, root, ["server/check.ts"], options), []);
    write(".nuxt/nuxt.d.ts", "export {};\n");
    assert.deepEqual(ownedNuxtImportDeclarations(ts, root, [".nuxt/nuxt.d.ts"], options), []);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});

test("import qualification preserves the historical whole packet and changes only the owning program", () => {
  const { root, options } = fixture();
  try {
    const historical = {
      files: [{ file: "src/app.ts", diagnostics: ["error:1:1 [TS2322] preserved"] }],
      programs: [
        {
          root: ".nuxt",
          tsconfig: "app.json",
          compilerOptions: { types: [] },
          files: ["src/app.ts"],
        },
        {
          root: ".nuxt",
          tsconfig: "server.json",
          compilerOptions: { types: [] },
          files: ["server/check.ts"],
        },
      ],
      errorCount: 1,
      warningCount: 0,
      fileCount: 1,
    };
    const snapshot = structuredClone(historical);
    const result = importedDeclarationMembership(
      ts,
      root,
      [
        { tsconfig: "app.json", files: [".nuxt/nuxt.d.ts"] },
        { tsconfig: "server.json", files: ["server/check.ts"] },
      ],
      new Map([
        ["app.json", options],
        ["server.json", options],
      ]),
      historical,
    );
    assert.deepEqual(historical, snapshot);
    assert.deepEqual(result.current, {
      files: [{ file: "src/app.ts", diagnostics: ["error:1:1 [TS2322] preserved"] }],
      programs: [
        {
          root: ".nuxt",
          tsconfig: "app.json",
          compilerOptions: { types: [] },
          files: [".nuxt/types/builder-env.d.ts", "src/app.ts"],
        },
        {
          root: ".nuxt",
          tsconfig: "server.json",
          compilerOptions: { types: [] },
          files: ["server/check.ts"],
        },
      ],
      errorCount: 1,
      warningCount: 0,
      fileCount: 1,
    });
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
