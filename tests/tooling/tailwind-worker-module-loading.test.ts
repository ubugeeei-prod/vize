import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const worker = readFileSync(
  new URL(
    "../../crates/vize_patina/src/rules/ecosystem/tailwind/design_system/worker.js",
    import.meta.url,
  ),
  "utf8",
);

for (const format of ["cjs", "esm"]) {
  for (const specifier of ["tailwindcss", "tailwindcss/theme.css", "tokens"]) {
    test(`Tailwind worker loads ${format} exports and CSS ${specifier}`, () => {
      const root = mkdtempSync(path.join(tmpdir(), "vize-tailwind-worker-"));
      try {
        const installed = path.join(root, "node_modules/tailwindcss");
        mkdirSync(installed, { recursive: true });
        writeFileSync(
          path.join(installed, "package.json"),
          JSON.stringify({
            name: "tailwindcss",
            version: "4.3.5",
            type: format === "cjs" ? "commonjs" : "module",
            exports: {
              ".": { style: "./index.css", default: "./index.js" },
              "./package.json": "./package.json",
              "./theme.css": "./theme.css",
            },
          }),
        );
        for (const css of ["index.css", "theme.css"])
          writeFileSync(path.join(installed, css), "@theme { --spacing: 0.25rem; }\n");
        if (specifier === "tokens") {
          const cssOnly = path.join(root, "node_modules/tokens");
          mkdirSync(cssOnly, { recursive: true });
          writeFileSync(
            path.join(cssOnly, "package.json"),
            '{"name":"tokens","version":"1.0.0"}\n',
          );
          writeFileSync(path.join(cssOnly, "index.css"), "@theme { --spacing: 0.25rem; }\n");
        }
        const loader = `async function load(css, options) {
          const sheet = await options.loadStylesheet(${JSON.stringify(specifier)}, options.base);
          if (!sheet.path.endsWith('.css') || !sheet.content.startsWith('@theme')) throw new Error('JavaScript was loaded as CSS');
          return { getClassOrder: classes => classes.map(name => [name, 1n]),
            candidatesToAst: classes => classes.map(name => [{kind:'rule', selector:'.'+name, nodes:[{kind:'declaration',property:'padding'}]}]) };
        }`;
        // Object.assign keeps the CommonJS loader off Node's synthetic named exports,
        // matching Tailwind's real CommonJS namespace.
        writeFileSync(
          path.join(installed, "index.js"),
          loader +
            (format === "cjs"
              ? "\nmodule.exports = Object.assign(function tailwind() {}, { __unstable__loadDesignSystem: load });\n"
              : "\nexport { load as __unstable__loadDesignSystem };\n"),
        );
        const entry = path.join(root, "app.css");
        writeFileSync(entry, `@import ${JSON.stringify(specifier)};\n`);
        const request = { id: 1, entry, classes: ["p-2", "p-4"] };
        const result = spawnSync(process.execPath, ["--input-type=module", "-e", worker], {
          input: JSON.stringify(request) + "\n",
          encoding: "utf8",
          timeout: 30_000,
        });
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stderr, "");
        assert.deepEqual(JSON.parse(result.stdout), {
          id: 1,
          ok: true,
          version: "4.3.5",
          facts: [
            { order: "1", signature: "\u0002&\u0001padding" },
            { order: "1", signature: "\u0002&\u0001padding" },
          ],
        });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
}
