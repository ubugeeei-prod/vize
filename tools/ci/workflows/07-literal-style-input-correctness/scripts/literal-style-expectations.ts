import { fixtures, nativeCss, scopedCss, type Fixture } from "./literal-style-inputs.ts";
import { call, json, string, type Json } from "./literal-style-io.ts";

export function span(source: string, token: string): readonly [number, number] {
  const from = source.indexOf(token);
  if (from < 0) throw new Error(`Missing independent authored token ${token}`);
  const start = Buffer.byteLength(source.slice(0, from));
  return [start, start + Buffer.byteLength(token)];
}
function position(text: string, byte: number): readonly [number, number] {
  const prefix = new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.from(text).subarray(0, byte),
  );
  const lines = prefix.split("\n");
  const last = lines.at(-1);
  if (last === undefined) throw new Error("Missing final position line");
  return [lines.length - 1, last.length];
}
const tokens = [
  [".card", ".card"],
  ["padding", "padding"],
  ["2px", "2px"],
  [".card.active", "&.active"],
  ["margin", "margin"],
  ["0 4px", "0 4px"],
  [".card .child", ".child"],
  ["opacity", "opacity"],
  ["1", "1"],
  [".final", ".final"],
  ["width", "width"],
  ["5px", "5px"],
] as const;
function snapshot(source: string, code: string, mapped: boolean, codec: unknown): Json {
  let cursor = 0;
  const links = mapped
    ? tokens.map(([generatedText, authoredText]) => {
        const from = code.indexOf(generatedText, cursor);
        if (from < cursor) throw new Error(`Missing independent generated token ${generatedText}`);
        cursor = from + generatedText.length;
        const start = Buffer.byteLength(code.slice(0, from));
        return {
          generated: [start, start + Buffer.byteLength(generatedText)],
          authored: span(source, authoredText),
          name: null,
          segment: true,
        };
      })
    : [];
  const lines: number[][][] = [];
  for (const link of links) {
    const generatedStart = link.generated.at(0);
    const authoredStart = link.authored.at(0);
    if (generatedStart === undefined || authoredStart === undefined)
      throw new Error("Missing independent range start");
    const [line, column] = position(code, generatedStart);
    const [originalLine, originalColumn] = position(source, authoredStart);
    while (lines.length <= line) lines.push([]);
    const current = lines.at(line);
    if (current === undefined) throw new Error("Missing independent generated line");
    current.push([column, 0, originalLine, originalColumn]);
  }
  const sourceMap = mapped
    ? {
        version: 3,
        file: "Original.vue",
        sources: ["Original.vue"],
        sourcesContent: [source],
        names: [],
        mappings: string(call(codec, "encode", [lines]), "codec mappings"),
      }
    : null;
  return json({ code, links, sourceMap });
}
function rules(source: string): Json {
  return json([
    {
      selector: ".card",
      selectorSpan: span(source, ".card"),
      group: 0,
      declarations: [
        {
          name: "padding",
          value: "2px",
          nameSpan: span(source, "padding"),
          valueSpan: span(source, "2px"),
        },
      ],
    },
    {
      selector: ".card.active",
      selectorSpan: span(source, "&.active"),
      group: 0,
      declarations: [
        {
          name: "margin",
          value: "0 4px",
          nameSpan: span(source, "margin"),
          valueSpan: span(source, "0 4px"),
        },
      ],
    },
    {
      selector: ".card .child",
      selectorSpan: span(source, ".child"),
      group: 0,
      declarations: [
        {
          name: "opacity",
          value: "1",
          nameSpan: span(source, "opacity"),
          valueSpan: span(source, "1"),
        },
      ],
    },
    {
      selector: ".final",
      selectorSpan: span(source, ".final"),
      group: 6,
      declarations: [
        {
          name: "width",
          value: "5px",
          nameSpan: span(source, "width"),
          valueSpan: span(source, "5px"),
        },
      ],
    },
  ]);
}
export function expectedRow(input: Fixture, codec: unknown): Json {
  if (input.refusal !== null)
    return json({
      id: input.id,
      language: input.language,
      source: input.source,
      result: {
        kind: "refusal",
        issue: {
          code: input.refusal.code,
          span: input.refusal.token === undefined ? null : span(input.source, input.refusal.token),
        },
      },
    });
  const trimmed = scopedCss.replace("}\n\n.final", "}\n.final");
  return json({
    id: input.id,
    language: input.language,
    source: input.source,
    result: {
      kind: "output",
      block: "\r\n" + input.body,
      rules: rules(input.source),
      classes: { names: ["active", "card", "child", "final"], complete: true },
      plain: snapshot(input.source, nativeCss, false, codec),
      mapped: snapshot(input.source, nativeCss, true, codec),
      scoped: snapshot(input.source, scopedCss, false, codec),
      scopedMapped: snapshot(input.source, scopedCss, true, codec),
      trimmed: snapshot(input.source, trimmed, false, codec),
      trimmedMapped: snapshot(input.source, trimmed, true, codec),
      diagnostics: [],
      fallbackCount: 0,
    },
  });
}
export function expectedCapture(codec: unknown): Json {
  return json({
    schema: "vize-literal-style-capture-v1",
    rows: fixtures.map((input) => expectedRow(input, codec)),
  });
}
