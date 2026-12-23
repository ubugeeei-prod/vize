// A failed SFC compile reaches the dev overlay and the terminal as a plugin
// error: the message a person reads, the `.vue` file, the line and column in
// that file, and the code around them. It used to be the compiler's `Debug`
// rendering of its error list, with positions inside the `<template>` block
// and nothing for the overlay to point at.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { createServer } from "vite";

import { codeFrame, fileErrorDetails, VizeSfcCompileError } from "./compile-error.ts";
import { compileBatch, compileFile } from "./compiler.ts";
import { vize } from "./index.ts";

const require = createRequire(import.meta.url);
const OPTIONS = { sourceMap: false, ssr: false, vapor: false };

const TEMPLATE_ERROR = `<script setup lang="ts">
import { ref } from "vue";
const counter = ref(0);
const formatLabel = (n: number) => \`#\${n}\`;
</script>

<template>
  <main>
    <h1>Title</h1>
    <p>{{ formatLabel(counter }}</p>
  </main>
</template>
`;
const TEMPLATE_MESSAGE = (file: string) =>
  `[vize] Compilation failed in ${file}:\n` +
  "  - Error parsing JavaScript expression: mismatched expression delimiters (10:11)";
const TEMPLATE_FRAME = [
  "8  |    <main>",
  "9  |      <h1>Title</h1>",
  "10 |      <p>{{ formatLabel(counter }}</p>",
  "   |            ^^^^^^^^^^^^^^^^^^^",
  "11 |    </main>",
  "12 |  </template>",
].join("\n");

const SCRIPT_ERROR = `<script setup lang="ts">
import { ref } from "vue";
const counter = ref(0;
</script>

<template>
  <p>{{ counter }}</p>
</template>
`;

function failure(run: () => unknown): VizeSfcCompileError {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof VizeSfcCompileError, String(error));
    return error;
  }
  throw new Error("the compile did not fail");
}

void test("a template error names its place in the file", () => {
  const error = failure(() => compileFile("/src/App.vue", new Map(), OPTIONS, TEMPLATE_ERROR));
  assert.equal(error.message, TEMPLATE_MESSAGE("/src/App.vue"));
  assert.equal(error.id, "/src/App.vue");
  assert.deepEqual(error.loc, { file: "/src/App.vue", line: 10, column: 10 });
  assert.equal(error.frame, TEMPLATE_FRAME);
  // The pinned compiler text stays available to a caller that reads it.
  assert.equal(error.diagnostics.length, 1);
  assert.match(error.diagnostics[0], /^Template compilation errors: \[CompilerError \{/);
});

void test("a script error keeps its message and gains its place", () => {
  const error = failure(() => compileFile("/src/App.vue", new Map(), OPTIONS, SCRIPT_ERROR));
  assert.equal(
    error.message,
    "[vize] Compilation failed in /src/App.vue:\n" +
      "  - <script setup> does not parse\n  Expected `,` or `)` but found `;` (3:22)",
  );
  assert.deepEqual(error.loc, { file: "/src/App.vue", line: 3, column: 21 });
  assert.equal(
    error.frame,
    [
      '1  |  <script setup lang="ts">',
      '2  |  import { ref } from "vue";',
      "3  |  const counter = ref(0;",
      "   |                       ^",
      "4  |  </script>",
      "5  |  ",
    ].join("\n"),
  );
});

void test("a batch reports the same located errors, file by file", () => {
  const cache = new Map();
  const { results } = compileBatch(
    [
      { path: "/src/Template.vue", source: TEMPLATE_ERROR },
      { path: "/src/Fine.vue", source: "<template><p>ok</p></template>\n" },
      { path: "/src/Script.vue", source: SCRIPT_ERROR },
    ],
    cache,
    OPTIONS,
    { log: false },
  );
  assert.deepEqual(
    results.map((result) => [result.path, result.errorDetails]),
    [
      [
        "/src/Template.vue",
        [
          {
            message: "Error parsing JavaScript expression: mismatched expression delimiters",
            code: "InvalidExpression",
            line: 10,
            column: 10,
            endLine: 10,
            endColumn: 29,
          },
        ],
      ],
      ["/src/Fine.vue", undefined],
      [
        "/src/Script.vue",
        [
          {
            message: "<script setup> does not parse\n  Expected `,` or `)` but found `;`",
            code: "SCRIPT_SETUP_SYNTAX",
            line: 3,
            column: 21,
            endLine: 3,
            endColumn: 22,
          },
        ],
      ],
    ],
  );
  assert.deepEqual([...cache.keys()], ["/src/Fine.vue"]);
});

void test("positions in a text with inlined src blocks are not positions in the file", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-compile-error-")));
  try {
    const file = path.join(root, "App.vue");
    fs.writeFileSync(path.join(root, "setup.ts"), "export const a = 1;\nexport const b = 2;\n");
    const source = `<script lang="ts" src="./setup.ts"></script>\n<template>\n  <p>{{ a( }}</p>\n</template>\n`;
    const error = failure(() => compileFile(file, new Map(), OPTIONS, source));
    assert.equal(
      error.message,
      `[vize] Compilation failed in ${file}:\n` +
        "  - Error parsing JavaScript expression: mismatched expression delimiters",
    );
    assert.equal(error.loc, undefined);
    assert.equal(error.frame, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  const details = [{ message: "m", code: "C", line: 2, column: 3, endLine: 2, endColumn: 4 }];
  assert.deepEqual(fileErrorDetails(details, "same", "same"), details);
  assert.deepEqual(fileErrorDetails(details, "inlined", "authored"), [{ message: "m", code: "C" }]);
  assert.equal(fileErrorDetails(undefined, "a", "a"), undefined);
});

void test("an error without details reads as before", () => {
  const error = new VizeSfcCompileError("/src/Old.vue", ["first", "second"]);
  assert.equal(error.message, "[vize] Compilation failed in /src/Old.vue:\n  - first\n  - second");
  assert.equal(error.loc, undefined);
  assert.equal(error.frame, undefined);
  assert.equal(codeFrame("a\nb", { message: "m" }), undefined);
  // A span that ends on a later line is underlined to the end of its first.
  assert.equal(
    codeFrame("ab\ncdef\ngh", { message: "m", line: 2, column: 1, endLine: 3, endColumn: 1 }),
    ["1  |  ab", "2  |  cdef", "   |   ^^^", "3  |  gh"].join("\n"),
  );
  // The frame splits lines where the native positions do.
  for (const terminator of ["\n", "\r", "\r\n", "\u2028", "\u2029"]) {
    assert.equal(
      codeFrame(["ab", "cdef"].join(terminator), {
        message: "m",
        line: 2,
        column: 1,
        endLine: 2,
        endColumn: 2,
      }),
      ["1  |  ab", "2  |  cdef", "   |   ^"].join("\n"),
    );
  }
});

void test("vite dev: the overlay gets the file, the place and the frame", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-compile-error-")));
  try {
    const file = path.join(root, "App.vue");
    fs.writeFileSync(file, TEMPLATE_ERROR);
    const server = await createServer({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [vize({ configMode: false })],
      resolve: { alias: [{ find: /^vue$/u, replacement: require.resolve("vue") }] },
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { middlewareMode: true, ws: false },
      appType: "custom",
    });
    try {
      const error = await server.transformRequest("/App.vue").then(
        () => assert.fail("the transform did not fail"),
        (reason: unknown) => reason as VizeSfcCompileError & { plugin?: string },
      );
      assert.equal(error.message, TEMPLATE_MESSAGE(file));
      assert.equal(error.id, file);
      assert.deepEqual(error.loc, { file, line: 10, column: 10 });
      assert.equal(error.frame, TEMPLATE_FRAME);
      assert.equal(error.plugin, "vite-plugin-vize:sfc");
    } finally {
      await server.close();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
