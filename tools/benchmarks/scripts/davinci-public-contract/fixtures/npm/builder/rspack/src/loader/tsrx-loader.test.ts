import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { TraceMap, originalPositionFor } from "@jridgewell/trace-mapping";
import { compileTsrx } from "@vizejs/native";
import vizeTsrxLoader from "./tsrx-loader.ts";
import type { VizeTsrxLoaderOptions } from "../types/index.ts";

const filename = "/project/src/Authored.tsrx";
const lines = [
  "#!/usr/bin/env node",
  '"use strict";',
  'const 雪 = "🌸";',
  "export function Alpha({ label: text = 'é🌸', count: n = 2, ...rest }: { label?: string; count?: number }) @{",
  "  const object = { text };",
  "  const quoted = '__props.text';",
  "  const upper = text.toUpperCase();",
  "  const pick = (text: string) => text;",
  '  <section class="marker" title={text}>{text as string}: {n}<i>tail</i></section>',
  "}",
  "export const tail = 雪;",
  "",
];

// Independent UTF-16 positions, including every JavaScript line terminator.
function position(text: string, offset: number) {
  const before = text.slice(0, offset).split(/\r\n|[\n\r\u2028\u2029]/);
  return { line: before.length, column: before.at(-1)!.length };
}

function compile(
  source: string,
  options: VizeTsrxLoaderOptions = {},
  context: { mode?: string; sourceMap?: boolean } = { sourceMap: true },
) {
  let code: string | undefined;
  let map: string | undefined;
  vizeTsrxLoader.call(
    {
      resourcePath: filename,
      mode: context.mode ?? "development",
      sourceMap: context.sourceMap,
      getOptions: () => options,
      emitWarning(error: Error) {
        throw error;
      },
      callback(error: Error | null, output: string, outputMap?: string) {
        if (error) throw error;
        code = output;
        map = outputMap;
      },
    } as never,
    source,
  );
  assert.equal(typeof code, "string");
  return { code: code!, map };
}

void test("TSRX authored maps retain exact host, setup alias, default and DOM token origins", () => {
  for (const ending of ["\n", "\r\n", "\r", "\u2028", "\u2029"]) {
    const source = lines.join(ending);
    const mapped = compile(source);
    assert.equal(mapped.code, compile(source, { sourceMap: false }).code);
    assert.ok(mapped.map);
    const document = JSON.parse(mapped.map) as { sources: string[]; sourcesContent: string[] };
    assert.deepEqual(document.sources, [filename]);
    assert.deepEqual(document.sourcesContent, [source]);
    const trace = new TraceMap(mapped.map);
    const at = (generated: number) => originalPositionFor(trace, position(mapped.code, generated));
    const exact = (generated: number, authored: number, name?: string) => {
      assert.ok(generated >= 0 && authored >= 0);
      const actual = at(generated);
      assert.deepEqual({ line: actual.line, column: actual.column }, position(source, authored));
      assert.equal(actual.source, filename);
      if (name !== undefined) assert.equal(actual.name, name);
    };
    exact(mapped.code.indexOf('"🌸"') + 3, source.indexOf('"🌸"') + 3);
    exact(mapped.code.indexOf("const Alpha") + 6, source.indexOf("Alpha("), "Alpha");
    exact(
      mapped.code.indexOf("__props.label.toUpperCase"),
      source.indexOf("text.toUpperCase"),
      "text",
    );
    exact(mapped.code.indexOf("label.toUpperCase"), source.indexOf("text.toUpperCase"), "text");
    exact(mapped.code.indexOf("text: __props.label") + 6, source.indexOf("text };"), "text");
    exact(mapped.code.indexOf("'__props.text'") + 3, source.indexOf("'__props.text'") + 3);
    exact(mapped.code.indexOf("=> text;") + 3, source.indexOf("=> text;") + 3);
    exact(mapped.code.indexOf("const rest") + 6, source.indexOf("...rest") + 3, "rest");
    exact(mapped.code.indexOf('"label":'), source.indexOf("label: text"));
    exact(mapped.code.indexOf("default: 'é🌸'") + 9, source.indexOf("'é🌸'"));
    exact(mapped.code.indexOf('"section"') + 1, source.indexOf("<section") + 1);
    exact(mapped.code.indexOf('class: "marker"'), source.indexOf('class="marker"'));
    exact(mapped.code.indexOf('"marker"') + 1, source.indexOf('"marker"') + 1);
    exact(mapped.code.lastIndexOf("tail = 雪"), source.lastIndexOf("tail = 雪"));

    // Every synthetic gap terminates GLB provenance from the preceding token.
    for (const generated of [
      mapped.code.indexOf("defineComponent as"),
      mapped.code.indexOf("/* @__PURE__ */"),
      mapped.code.indexOf("_useAttrs()"),
      mapped.code.indexOf("(_ctx, _cache)"),
      mapped.code.indexOf("\n}") + 1,
      mapped.code.search(/_createElement(?:Block|VNode)\(/),
      mapped.code.indexOf("default: "),
      mapped.code.indexOf("text: __props.label") + 4,
      mapped.code.indexOf("'é🌸'", mapped.code.indexOf("default: ")) + "'é🌸'".length,
      mapped.code.length,
    ]) {
      assert.ok(generated >= 0);
      assert.equal(
        at(generated).source,
        null,
        `synthetic offset ${generated} with ${JSON.stringify(ending)}`,
      );
    }
    // A markup expression is deliberately unmapped until its native rewrite
    // owner records proven identifier edits, including TS erasure.
    const render = mapped.code.indexOf("(_ctx, _cache)");
    let alias = mapped.code.indexOf("__props.label", render);
    assert.ok(alias > render);
    while (alias >= 0) {
      assert.equal(at(alias).source, null);
      assert.equal(at(alias + "__props.".length).source, null);
      alias = mapped.code.indexOf("__props.label", alias + 1);
    }
  }
});

void test("TSRX source-map options follow explicit loader options and the devtool context", () => {
  const source = lines.join("\n");
  assert.ok(compile(source, {}, { sourceMap: true }).map);
  assert.equal(compile(source, {}, { sourceMap: false }).map, undefined);
  assert.ok(compile(source, { sourceMap: true }, { sourceMap: false }).map);
  assert.equal(compile(source, { sourceMap: false }, { sourceMap: true }).map, undefined);
  assert.ok(compile(source, {}, {}).map);
  assert.equal(compile(source, {}, { mode: "production" }).map, undefined);
});

void test("a generated component declaration maps to its function id before a same-name type parameter", () => {
  const source = "export function Alpha<Alpha>() @{ <p /> }";
  const { code, map } = compile(source);
  assert.ok(map);
  const origin = originalPositionFor(
    new TraceMap(map),
    position(code, code.indexOf("const Alpha") + 6),
  );
  assert.equal(origin.source, filename);
  assert.equal(origin.column, source.indexOf("Alpha<"));
  assert.equal(origin.name, "Alpha");
});

void test("duplicate prop keys retain each original parameter property span", () => {
  const source =
    "export function Card({ label: first, label: second }) @{ <p>{first}{second}</p> }";
  const { code, map } = compile(source);
  assert.ok(map);
  const trace = new TraceMap(map);
  const first = code.indexOf('"label"');
  const second = code.indexOf('"label"', first + 1);
  assert.ok(first >= 0 && second > first);
  assert.equal(
    originalPositionFor(trace, position(code, first)).column,
    source.indexOf("label: first"),
  );
  assert.equal(
    originalPositionFor(trace, position(code, second)).column,
    source.indexOf("label: second"),
  );
});

void test("cached static trees keep gaps until their writer records provenance directly", () => {
  const fixture = path.resolve(
    import.meta.dirname,
    "../../../../../tests/_fixtures/tsrx/mount/and.tsrx",
  );
  const source = fs.readFileSync(fixture, "utf8");
  const { code, map } = compile(source);
  assert.ok(map);
  assert.ok(code.includes("_cache[0]"));
  const trace = new TraceMap(map);
  for (const text of ['"before"', '"after"']) {
    const offset = code.indexOf(text);
    assert.ok(offset >= 0);
    assert.equal(originalPositionFor(trace, position(code, offset + 1)).source, null);
  }
  const direct = originalPositionFor(trace, position(code, code.indexOf('"div"') + 1));
  assert.deepEqual(
    { line: direct.line, column: direct.column },
    position(source, source.indexOf("<div>") + 1),
  );
});

void test("all 30 admitted TSRX fixtures keep identical code with a genuine requested map", () => {
  const root = path.resolve(import.meta.dirname, "../../../../../tests/_fixtures/tsrx");
  const admitted: string[] = [];
  for (const directory of ["", "mount"]) {
    for (const entry of fs.readdirSync(path.join(root, directory)).sort()) {
      if (!entry.endsWith(".tsrx")) continue;
      const source = fs.readFileSync(path.join(root, directory, entry), "utf8");
      const plain = compileTsrx(source, { filename, target: "dom", sourceMap: false });
      if (plain.errors.length > 0) continue;
      const mapped = compileTsrx(source, { filename, target: "dom", sourceMap: true });
      assert.deepEqual(mapped.errors, [], `${directory}/${entry}`);
      assert.equal(mapped.code, plain.code, `${directory}/${entry}`);
      assert.ok(mapped.map, `${directory}/${entry}`);
      const trace = new TraceMap(mapped.map!);
      assert.deepEqual(trace.sourcesContent, [source]);
      admitted.push(directory ? `${directory}/${entry}` : entry);
    }
  }
  assert.deepEqual(
    admitted.sort(),
    [
      "components.tsrx",
      "mount/and.tsrx",
      "mount/attributes.tsrx",
      "mount/branches.tsrx",
      "mount/counter.tsrx",
      "mount/default.tsrx",
      "mount/directive.tsrx",
      "mount/dynamic.tsrx",
      "mount/empty-consumers.tsrx",
      "mount/empty-fragments.tsrx",
      "mount/empty.tsrx",
      "mount/loops.tsrx",
      "mount/map.tsrx",
      "mount/nested.tsrx",
      "mount/props.tsrx",
      "mount/returns.tsrx",
      "mount/shadow.tsrx",
      "mount/slots.tsrx",
      "mount/typed.tsrx",
      "mount/values.tsrx",
      "syntax-arrow-generic.tsrx",
      "syntax-asi.tsrx",
      "syntax-compare.tsrx",
      "syntax-empty-container.tsrx",
      "syntax-for-destructure.tsrx",
      "syntax-generic-tags.tsrx",
      "syntax-gt-text.tsrx",
      "syntax-template-literal-attr.tsrx",
      "syntax-trailing-semi-render.tsrx",
      "syntax-url-text.tsrx",
    ].sort(),
  );
});
