import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { rspack, type Stats } from "@rspack/core";
import { packageLoaderAliases } from "./test/helpers.ts";
import { compilationError } from "./loader/diagnostics.ts";

async function diagnostic(t: TestContext, entry: string, files: Record<string, string>) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rspack-errors-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files))
    fs.writeFileSync(path.join(root, name), source);
  const compiler = rspack({
    mode: "development",
    context: root,
    entry: `./${entry}`,
    devtool: false,
    output: { path: path.join(root, "dist") },
    resolveLoader: { alias: packageLoaderAliases },
    module: {
      rules: [
        { test: /\.vue$/, loader: "@vizejs/rspack-plugin/loader" },
        { test: /\.[jt]sx$/, loader: "@vizejs/rspack-plugin/jsx-loader" },
      ],
    },
  });
  const stats = await new Promise<Stats>((resolve, reject) => {
    compiler.run((error, result) => {
      compiler.close((closeError) => {
        if (error || closeError) reject(error ?? closeError);
        else if (result) resolve(result);
        else reject(new Error("Missing compilation"));
      });
    });
  });
  const errors = stats.toJson({ all: false, errors: true }).errors ?? [];
  assert.equal(errors.length, 1, JSON.stringify(errors));
  return errors[0].message;
}

void test("one loader failure lists each template diagnostic at its SFC position", async (t) => {
  const message = await diagnostic(t, "App.vue", {
    "App.vue": `<script setup>const name = "a"</script>
<template>
  <div v-for="item of" :key="item">name</div>
  <div v-if>here</div>
</template>`,
  });
  assert.match(message, /App\.vue:3:15 \[VForMalformedExpression\] v-for has invalid expression/);
  assert.match(message, /App\.vue:4:8 \[VIfNoExpression\]/);
  assert.match(message, /\^{7}/);
  assert.doesNotMatch(message, /CompilerError \{|SourceLocation \{/);
});

void test("external template diagnostics use the authored file even without devtool", async (t) => {
  const message = await diagnostic(t, "App.vue", {
    "App.vue": '<script src="./main.js"/>\n<template src="./view.html" />',
    "main.js": "export default {\n  name: 'Probe'\n}",
    "view.html": "<section>\r\n  <div v-if>here</div>\r\n</section>",
  });
  assert.match(message, /view\.html:2:8 \[VIfNoExpression\]/);
  assert.match(message, /2\s*\|\s+<div v-if>/);
});

void test("an inlined script does not move a diagnostic in the authored template", async (t) => {
  const message = await diagnostic(t, "App.vue", {
    "App.vue": '<script src="./main.js" />\n<template>\n<p v-if>here</p>\n</template>',
    "main.js": "export default {\n  name: 'Probe'\n}",
  });
  assert.match(message, /App\.vue:3:4 \[VIfNoExpression\]/);
});

void test("JSX syntax errors use UTF-16 columns and a code frame", async (t) => {
  const message = await diagnostic(t, "Card.tsx", {
    "Card.tsx": 'const label = "é";\nexport default () => <p>é<em>{label + }</em></p>;\n',
  });
  assert.match(message, /Card\.tsx:2:39 Unexpected token/);
  assert.match(message, /2\s*\|\s+export default/);
});

void test("external template positions count CR and Unicode line breaks", async (t) => {
  const message = await diagnostic(t, "App.vue", {
    "App.vue": '<!-- 雪 -->\u2028<template src="./view.html" />',
    "view.html": "<section>\r<p/>\u2028<div v-if>here</div>\u2029</section>",
  });
  assert.match(message, /view\.html:3:6 \[VIfNoExpression\]/);
  assert.match(message, /3\s*\|\s+<div v-if>/);
});

void test("the loaded script can belong to script setup or the adjacent normal script", () => {
  const script = { filename: "main.js", content: "const bad = 1" };
  const failure = {
    errors: ["invalid"],
    errorDetails: [{ message: "invalid", line: 2, column: 6 }],
  };
  const setup = compilationError(
    "Card.vue",
    '<script setup src="./main.js" />',
    failure,
    "<script setup>\nconst bad = 1\n</script>",
    { script },
  );
  assert.match(setup.message, /main\.js:1:7 invalid/);
  assert.match(setup.message, /1\s*\|\s+const bad/);

  const inline = compilationError(
    "Card.vue",
    '<script src="./main.js" />\r<script setup>\rconst bad = 1\r</script>',
    { errors: ["invalid"], errorDetails: [{ message: "invalid", line: 5, column: 6 }] },
    "<script>\nconst bad = 1\n</script>\r<script setup>\rconst bad = 1\r</script>",
    { script },
  );
  assert.match(inline.message, /Card\.vue:3:7 invalid/);
});

void test("plain errors remain readable when the native binding has no details", () => {
  const error = compilationError("Card.vue", "", { errors: ["first", "second"] });
  assert.equal(error.message, "[vize] Compilation failed for Card.vue:\nfirst\nsecond");
});

void test("rebased imports do not point into generated text or shift later script lines", () => {
  const script = { filename: "lib/main.js", content: "import x from './x'\nexport default x" };
  const error = compilationError(
    "Card.vue",
    '<script src="./lib/main.js" />',
    {
      errors: ["first", "second"],
      errorDetails: [
        { message: "first", line: 2, column: 17, code: "Import" },
        { message: "second", line: 3, column: 15 },
      ],
    },
    "<script>\nimport x from './lib/x'\nexport default x\n</script>",
    { script },
  );
  assert.match(error.message, /Card\.vue \[Import\] first/);
  assert.match(error.message, /lib\/main\.js:2:16 second/);
  assert.doesNotMatch(error.message, /\.\/lib\/x/);
});
