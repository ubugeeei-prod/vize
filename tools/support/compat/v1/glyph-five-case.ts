import assert from "node:assert/strict";
import { V1_CASES, type V1Case } from "./support-matrix.ts";

const layouts = ["unicode-space", "crlf", "symlink"] as const;
const versions = ["2.7", "3.x"] as const;
const extensions = ["vue", "art-vue"] as const;

type Result = { code: string; changed: boolean } | { error: { code: string; message: string } };

export interface GlyphExample {
  id: string;
  kind: V1Case;
  filename: string;
  vueVersion: string;
  text: string;
  edit: { start: number; end: number; text: string } | null;
  expected: Result[];
}

function scenarios(
  vue: (typeof versions)[number],
  extension: (typeof extensions)[number],
  layout: (typeof layouts)[number],
): GlyphExample[] {
  const art = extension === "art-vue";
  const folder = layout === "unicode-space" ? "unicode 雪🌸" : layout;
  const filename = folder + (art ? "/Probe.art.vue" : "/Probe.vue");
  const newline = layout === "crlf" ? "\r\n" : "\n";
  const input = (body: string) =>
    [
      art ? '<art><variant name="雪">' : "<template>",
      body,
      art ? "</variant></art>" : "</template>",
      "",
    ].join(newline);
  const output = (body: string) =>
    (art
      ? ["<art>", '  <variant name="雪">', "    " + body, "  </variant>", "</art>", ""]
      : ["<template>", "  " + body, "</template>", ""]
    ).join(newline);
  const valid = input('<p>{{message|format-date("en")}}</p>');
  const formatted = output(
    vue === "2.7"
      ? '<p>{{ message | format-date("en") }}</p>'
      : '<p>{{ message | (format - date("en")) }}</p>',
  );
  const original = '|format-date("en")';
  const start = valid.indexOf(original);
  assert.ok(start > 0);
  const broken = valid.replace(original, " + ");
  return V1_CASES.map((kind) => {
    const invalid = kind === "negative";
    const vueVersion = invalid ? (vue === "2.7" ? "2.0" : "3.6") : vue === "2.7" ? "2.7" : "3";
    const text =
      kind === "boundary"
        ? input("<p>雪🌸{{count}}</p>")
        : kind === "malformed-edit"
          ? broken
          : valid;
    const edit =
      kind === "malformed-edit"
        ? { start, end: start + original.length, text: " + " }
        : kind === "repair"
          ? { start, end: start + 3, text: original }
          : null;
    const code =
      kind === "boundary"
        ? output("<p>雪🌸{{ count }}</p>")
        : kind === "malformed-edit"
          ? output("<p>{{ message + }}</p>")
          : formatted;
    const expected: Result[] = invalid
      ? [
          {
            error: {
              code: "InvalidArg",
              message:
                filename +
                ': unknown vue.version "' +
                vueVersion +
                '": expected "4", "3" (default), "2.7", "2", "1", "0.11", or "0.10"',
            },
          },
        ]
      : [
          { code, changed: true },
          { code, changed: false },
        ];
    return {
      id: "glyph-vue" + vue + "/" + extension + "/" + kind,
      kind,
      filename,
      vueVersion,
      text,
      edit,
      expected,
    };
  });
}

// The expectations are authored independently of the candidate. Vue 2 filters
// and Vue 3 bitwise expressions must continue to print differently.
export function glyphExamples(): GlyphExample[] {
  return versions.flatMap((vue) =>
    extensions.flatMap((extension) =>
      layouts.flatMap((layout) => scenarios(vue, extension, layout)),
    ),
  );
}

export function observeGlyph(
  examples: GlyphExample[],
  format: (text: string, filename: string, version: string) => { changed: boolean; code: string },
) {
  let text = "";
  return examples.map(({ id, filename, vueVersion, edit, text: authored, kind }) => {
    if (kind === "positive") text = authored;
    if (edit) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
    const input = edit ? text : authored;
    assert.equal(input, authored, id + " must replay the exact edit");
    const results: Result[] = [];
    try {
      const first = format(input, filename, vueVersion);
      results.push(first);
      results.push(format(first.code, filename, vueVersion));
    } catch (error) {
      assert.ok(error instanceof Error && "code" in error && typeof error.code === "string");
      results.push({ error: { code: error.code, message: error.message } });
    }
    return { id, filename, vueVersion, text: input, edit, results };
  });
}

export type GlyphRows = ReturnType<typeof observeGlyph>;

export function verifyGlyph(rows: GlyphRows) {
  const expected = glyphExamples().map(({ kind: _kind, expected: results, ...input }) => ({
    ...input,
    results,
  }));
  assert.deepEqual(rows, expected, "exact Glyph input, order, error, output and idempotence");
}
