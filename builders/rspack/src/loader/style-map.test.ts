import assert from "node:assert/strict";
import { test } from "node:test";
import { TraceMap, originalPositionFor } from "@jridgewell/trace-mapping";
import scopeLoader from "./scope-loader.ts";
import styleLoader from "./style-loader.ts";
import { preprocessorMap, styleMap, type StyleMap } from "./style-map.ts";

const scoped = "?vue&type=style&scoped=sample&index=1&lang=css";
const resourcePath = "/project/App.vue";

function run(
  loader: typeof styleLoader | typeof scopeLoader,
  source: string,
  input?: StyleMap,
  resourceQuery = scoped,
  sourceMap = true,
) {
  let result: { code: string; map?: StyleMap } | undefined;
  loader.call(
    {
      resourcePath,
      resourceQuery,
      sourceMap,
      addDependency() {},
      async: () => (error: Error | null, code: string, map?: StyleMap) => {
        assert.equal(error, null);
        result = { code, map };
      },
    } as never,
    source,
    input,
  );
  assert.ok(result);
  return result;
}

function trace(result: { code: string; map?: StyleMap }, marker: string) {
  const offset = result.code.indexOf(marker);
  assert.notEqual(offset, -1);
  const prefix = result.code.slice(0, offset);
  assert.equal(typeof result.map, "string");
  const map = new TraceMap(result.map as string);
  const { source, line, column } = originalPositionFor(map, {
    line: prefix.split("\n").length,
    column: offset - prefix.lastIndexOf("\n") - 1,
  });
  return { source, line, column, content: map.sourcesContent };
}

void test("repeated blocks keep their own UTF-16 locations after v-bind and scoping", () => {
  const block = "<style scoped>.same { color: v-bind(accent); }\r\n.tail { margin: 0; }</style>";
  const source = ["<template>🍀</template>", block, "<!--🌿-->" + block].join("\r\n");
  const extracted = run(styleLoader, source);
  assert.match(extracted.code, /var\(--/);
  const result = run(scopeLoader, extracted.code, extracted.map);
  assert.match(result.code, /\.same\[data-v-sample\]/);
  const origin = { source: resourcePath, content: [source] };
  assert.deepEqual(trace(result, ".same"), {
    ...origin,
    line: 4,
    column: "<!--🌿--><style scoped>".length,
  });
  assert.deepEqual(trace(result, ".tail"), { ...origin, line: 5, column: 0 });
});

void test("scoping composes object and string maps from preprocessors after comment removal", () => {
  const source = "/* header */\n.card { padding: 2px; }\n.note { margin: 1px; }";
  const map = {
    version: 3,
    file: "style.css",
    sources: ["card.scss", "_note.scss"],
    sourcesContent: ["\n\n.card { padding: $pad; }", ".note { margin: $gap; }"],
    mappings: ";AAEA;ACFA",
    names: [],
  };
  for (const input of [map, JSON.stringify(map)]) {
    const result = run(scopeLoader, source, input);
    assert.deepEqual(trace(result, ".card"), {
      source: "card.scss",
      line: 3,
      column: 0,
      content: map.sourcesContent,
    });
    assert.deepEqual(trace(result, ".note"), {
      source: "_note.scss",
      line: 1,
      column: 0,
      content: map.sourcesContent,
    });
    assert.equal(run(scopeLoader, source, input, "?vue&type=style").map, input);
    assert.equal(run(styleLoader, source, input, "?vue&type=script").map, input);
  }
});

void test("sourceRoot resolves the SFC without rebasing imported or unmapped lines", () => {
  for (const [root, filename] of [
    ["/project/", resourcePath],
    ["file:///project", resourcePath],
    ["file:///C:/project", "C:\\project\\App.vue"],
    ["C:\\project", "C:\\project\\App.vue"],
  ]) {
    const context = { resourcePath: filename, _module: {} } as unknown as Parameters<
      typeof preprocessorMap
    >[0];
    const block = ".rule { color: red; }";
    const tag = '<style lang="scss">';
    const source = "<template>🍀</template>\n" + tag + block + "</style>";
    styleMap(filename, source, undefined, block, 0, context._module);
    const partial = ".other { color: blue; }";
    const code = "/* generated */\n" + partial + "\n" + block;
    const input = JSON.stringify({
      version: 3,
      sourceRoot: root,
      sources: ["_other.scss", "App.vue"],
      sourcesContent: [partial, source],
      names: [],
      mappings: ";AAAA;ACAA",
    });
    const map = preprocessorMap(context, code, input);
    const rule = trace({ code, map }, ".rule");
    assert.deepEqual([rule.line, rule.column], [2, tag.length]);
    assert.ok(rule.content?.includes(source));
    const other = trace({ code, map }, ".other");
    assert.deepEqual([other.line, other.column], [1, 0]);
    assert.ok(other.source?.endsWith("_other.scss"));
    assert.ok(other.content?.includes(partial));
  }
});

void test("overlapping nonempty lines use the mapped selector to disambiguate the origin", () => {
  const context = { resourcePath, _module: {} } as unknown as Parameters<typeof preprocessorMap>[0];
  const code = ".rule { color: red; }";
  const block = "\n$color: red;\n" + code;
  const source = '<template/>\n<style lang="scss">' + block + "</style>";
  styleMap(resourcePath, source, undefined, block, 0, context._module);
  const input = JSON.stringify({
    version: 3,
    sources: [resourcePath],
    sourcesContent: [source],
    names: [],
    mappings: "AAEA",
  });
  const map = preprocessorMap(context, code, input);
  const rule = trace({ code, map }, ".rule");
  assert.deepEqual([rule.line, rule.column], [4, 0]);
});

void test("same-line SFC coordinates apply the opening tag offset only once", () => {
  const tag = '<style lang="scss">';
  const code = ".same { color: red; }";
  const source = tag + code + "</style>";
  for (const mappings of ["AAAA", "AAAmB"]) {
    const context = { resourcePath, _module: {} } as unknown as Parameters<
      typeof preprocessorMap
    >[0];
    styleMap(resourcePath, source, undefined, code, 0, context._module);
    const input = JSON.stringify({
      version: 3,
      sources: [resourcePath],
      sourcesContent: [source],
      names: [],
      mappings,
    });
    const map = preprocessorMap(context, code, input);
    const rule = trace({ code, map }, ".same");
    assert.deepEqual([rule.line, rule.column], [1, tag.length]);
  }
});

void test("disabled or invalid maps do not invent locations for intermediate CSS", () => {
  const source = "<style></style><style scoped>.a { color: red; }</style>";
  const result = run(styleLoader, source, undefined, scoped, false);
  assert.equal(result.map, undefined);
  assert.equal(run(scopeLoader, result.code).map, undefined);
  assert.equal(run(scopeLoader, result.code, "{").map, undefined);
});

void test("an inline scoped rule maps to the live selector below a matching comment", () => {
  const source = "<style scoped>\n/* .a */\n.a { color:blue }\n</style>";
  const extracted = run(styleLoader, source, undefined, "?vue&type=style&index=0&scoped=x");
  const result = run(scopeLoader, extracted.code, extracted.map);
  const { line, column } = trace(result, ".a");
  assert.deepEqual([line, column], [3, 0]);
});

void test("a selector inside a removed comment cannot capture the real rule's source", () => {
  const source = "/* .a */\n.a { color: red; }";
  const input = {
    version: 3,
    file: "style.css",
    sources: ["header.scss", "rule.scss"],
    sourcesContent: source.split("\n"),
    names: [],
    mappings: "AAAA;ACAA",
  };
  const pos = trace(run(scopeLoader, source, input), ".a");
  assert.deepEqual([pos.source, pos.line, pos.column], ["rule.scss", 1, 0]);
});

void test("masked Unicode comments keep later columns and quoted markers intact", () => {
  const prefix = '<style scoped>.prefix { content: "/* literal */"; } /* .a 🐱 */ ';
  const source = "<style></style>\n" + prefix + ".a { color: red; }</style>";
  const extracted = run(styleLoader, source);
  const result = run(scopeLoader, extracted.code, extracted.map);
  assert.match(result.code, /\/\* literal \*\//);
  assert.deepEqual(trace(result, ".a"), {
    source: resourcePath,
    line: 2,
    column: prefix.length,
    content: [source],
  });
});
