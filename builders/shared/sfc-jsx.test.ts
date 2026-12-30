import assert from "node:assert/strict";
import { test } from "node:test";
import jsTokens from "js-tokens";
import { findSfcJsxScript, lowerSfcJsx } from "./sfc-jsx.ts";

type Input = Parameters<typeof lowerSfcJsx>[0];
type Host = Parameters<typeof lowerSfcJsx>[1];

function input(code: string): Input {
  return {
    filePath: "App.vue",
    source: `<script setup lang="tsx">${code}</script>`,
    script: { lang: "tsx", line: 1 },
    compiled: { code, scopeId: "abc", hasScoped: false },
    emitted: { code, map: null },
    settings: {},
    ssr: false,
  };
}

// Only the error path needs the SFC parser. No native binding or builder is
// required to exercise the rules for an assembled module.
function host(compile: Host["compile"]): Host {
  return {
    tokenize: jsTokens,
    compile,
    parseSfc() {
      assert.fail("unexpected diagnostic reparse");
    },
    fail(problem) {
      throw new Error(typeof problem === "string" ? problem : JSON.stringify(problem));
    },
  };
}

void test("reads the last lang attribute and counts the opening line across CRLF", () => {
  const detect = (source: string) =>
    findSfcJsxScript(source, () => assert.fail("unexpected parse"));
  assert.deepEqual(detect('<template/>\r\n<script setup lang="ts" lang=tsx>'), {
    lang: "tsx",
    line: 2,
  });
  assert.equal(detect('<script lang="jsx" lang="js">'), null);
  assert.equal(detect('<script lang="ts" title=\'lang="jsx"\'>'), null);
});

const helper = 'import { createElementVNode as _createElementVNode } from "vue"';
const render = "const render = () => <div/>";

const withHelper = host((code) => {
  assert.doesNotMatch(code, /_createElementVNode|_ref/);
  assert.equal(code.split("\n")[1], render);
  return { code: `${helper}\n${code}`, map: null, warnings: [] };
});

void test("merges identical helpers while retaining other imports on their mapped line", () => {
  const original = 'import { createElementVNode as _createElementVNode, ref as _ref } from "vue"';
  const result = lowerSfcJsx(input(`${original}\n${render}`), withHelper);
  assert.equal(result.code, `${helper}\nimport { ref as _ref } from "vue"\n${render}`);
});

void test("restores only generated helpers and preserves authored placeholder text", () => {
  const authored = 'const labels = ["/*vize-sfc-helpers:0*/", "/*vize-sfc-helpers:9*/"]';
  const identity = host((code) => ({ code, map: null, warnings: [] }));
  assert.equal(lowerSfcJsx(input(authored), identity).code, authored);

  const original = 'import { createElementVNode as _createElementVNode, ref as _ref } from "vue"';
  const result = lowerSfcJsx(input([original, render, authored].join("\n")), withHelper);
  assert.equal(
    result.code,
    [helper, 'import { ref as _ref } from "vue"', render, authored].join("\n"),
  );
});

void test("import-shaped template text and comments do not become Vue helpers", () => {
  const text = [
    "const message = `雪",
    "import { ref as _ref } from 'vue';",
    "`;",
    "/*",
    "import { computed as _computed } from 'vue';",
    "*/",
  ].join("\r\n");
  const echo = host((code) => ({ code, map: null, warnings: [] }));
  assert.equal(lowerSfcJsx(input(text), echo).code, text);

  // The fake _ref must neither be masked nor count as a preamble binding.
  const real = 'import { ref as _ref } from "vue"';
  const code = [text, real, render].join("\n");
  const result = lowerSfcJsx(
    input(code),
    host((masked) => {
      assert.ok(masked.startsWith(text));
      assert.ok(!masked.includes(real));
      assert.equal(masked.split("\n").length, code.split("\n").length);
      return { code: helper + "\n" + masked, map: null, warnings: [] };
    }),
  );
  assert.equal(result.code, helper + "\n" + code);
});

void test("rejects an authored alias that would be rebound to a different helper", () => {
  const code = `import { ref as _createElementVNode } from "vue"\n${render}`;
  assert.throws(
    () => lowerSfcJsx(input(code), withHelper),
    /ref as _createElementVNode.*rename the local in <script lang="tsx"> \(line 1\)/,
  );
});

const sfcMap = { version: 3, sources: ["App.vue"], names: [], mappings: "AAAA" };

void test("SSR requests VNodes and forwards the compiler map and warnings to the caller", () => {
  const module = input(render);
  module.ssr = true;
  module.settings = { jsxMode: "vapor", vapor: true, jsxCompat: "babel" };
  module.emitted.map = sfcMap;
  const map = JSON.stringify({ ...sfcMap, sources: ["module.tsx"] });
  const output = { code: "render()", map, warnings: ["warn"] };
  const result = lowerSfcJsx(
    module,
    host((_, options) => {
      assert.equal(options.lang, "tsx");
      assert.equal(options.jsxMode, "vdom");
      assert.equal(options.vapor, false);
      assert.equal(options.jsxCompat, "babel");
      assert.equal(options.ssr, true);
      assert.equal(options.sourceMap, true);
      return output;
    }),
  );
  assert.deepEqual(result, output);
});

void test("passes the Vapor scope and keeps the generated export and hot update outside JSX", () => {
  const body = "const _sfc_main = () => <div/>";
  const suffix = "\n_sfc_main.__vapor = true\nexport default _sfc_main";
  const module = input(body + suffix);
  module.compiled.hasScoped = true;
  module.settings.vapor = true;
  module.emitted.code += "\nhotUpdate()";
  const result = lowerSfcJsx(
    module,
    host((code, options) => {
      assert.equal(code, body);
      assert.deepEqual(options.hostScope, { component: "_sfc_main", scopeId: "data-v-abc" });
      assert.equal(options.sourceMap, false);
      return { code: "lowered()", map: null, warnings: [] };
    }),
  );
  assert.equal(result.code, `lowered()${suffix}\nhotUpdate()`);
});

void test("recovers authored positions from byte offsets and falls back to the script line", () => {
  const tag = '<script setup lang="tsx">';
  const firstLine = "<template>雪</template>";
  const secondLine = `<!--🐱-->${tag}`;
  const prefix = `${firstLine}\r\n${secondLine}`;
  const module = input("assembled");
  module.emitted.map = sfcMap;
  module.source = `${prefix}${render}</script>`;
  module.script.line = 2;
  const start = Buffer.byteLength(prefix);
  const end = start + Buffer.byteLength(render);
  const detail = { message: "invalid JSX", line: 2, column: secondLine.length };
  const compiler = host((code, options) => {
    if (code === "assembled") {
      assert.equal(options.sourceMap, true);
      return { errors: [detail.message, "generated error"] };
    }
    assert.equal(code, " ".repeat(firstLine.length) + "\r\n" + " ".repeat(detail.column) + render);
    assert.equal(options.sourceMap, false);
    assert.equal(options.hostScope, undefined);
    return { errors: [detail.message], errorDetails: [detail] };
  });
  compiler.parseSfc = () => ({
    script: null,
    scriptSetup: {
      loc: { start, end, tagStart: start - tag.length, tagEnd: end + "</script>".length },
    },
    template: null,
    styles: [],
  });
  compiler.fail = (problem) => {
    assert.deepEqual(problem, [
      detail,
      { message: 'generated error in <script lang="tsx"> (line 2)' },
    ]);
    throw new Error("reported");
  };
  assert.throws(() => lowerSfcJsx(module, compiler), /reported/);
});
