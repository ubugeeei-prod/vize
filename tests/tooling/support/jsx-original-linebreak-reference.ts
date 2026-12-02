/** Pinned Babel sees the exact original bytes, before any whitespace policy. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { captureAdditionalComponentPolicies } from "./jsx-component-reference-contract.ts";

const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const { transformSync, parseSync } = require("@babel/core");
const jsx = require("@vue/babel-plugin-jsx");
const hash = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const units = [
  ["lf", "\n"],
  ["crlf", "\r\n"],
  ["cr", "\r"],
  ["entity-cr", "&#13;"],
  ["tab", "\t"],
  ["nbsp", "\u00a0"],
  ["line-separator", "\u2028"],
  ["paragraph-separator", "\u2029"],
  ["space", " "],
  ["cr-tab", "\r\t"],
] as const;
export const originalLinebreakInputs = units.flatMap(([name, unit]) =>
  ["sole", "mixed"].map((shape) => ({
    id: `${name}-${shape}`,
    source:
      'const Local = ObjectComponent;\nconst render = () => receive(<Local id={read("id")}>' +
      (shape === "sole"
        ? `${unit}{/* before */}{read("child")}{/* after */}${unit}`
        : `A${unit}B{read("child")}C${unit}D`) +
      "</Local>);",
  })),
);

function originalPositions(value: unknown, source: string) {
  const rows: {
    type: string;
    start: number;
    end: number;
    originalBase64: string;
    value: unknown;
    location: unknown;
  }[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (node === null || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    if (
      ["JSXText", "JSXExpressionContainer", "JSXOpeningElement", "JSXClosingElement"].includes(
        String(record.type),
      )
    ) {
      assert.equal(typeof record.start, "number");
      assert.equal(typeof record.end, "number");
      const start = record.start as number;
      const end = record.end as number;
      rows.push({
        type: String(record.type),
        start,
        end,
        originalBase64: Buffer.from(source.slice(start, end)).toString("base64"),
        value: record.type === "JSXText" ? record.value : null,
        location: record.loc,
      });
    }
    for (const [key, child] of Object.entries(record))
      if (!["loc", "extra", "comments", "leadingComments", "trailingComments"].includes(key))
        visit(child);
  };
  visit(value);
  return rows;
}

export async function captureOriginalLinebreakReference() {
  const packet = await captureAdditionalComponentPolicies(originalLinebreakInputs);
  return {
    ...packet,
    originalInputContract:
      "Original literal UTF-8 source goes directly to pinned Babel for transform, AST positions, map and runtime; no normalization before any provider invocation",
    providers: Object.fromEntries(
      ["@babel/core", "@babel/parser", "@vue/babel-plugin-jsx"].map((name) => {
        const entry = require.resolve(name);
        return [name, { sha256: hash(fs.readFileSync(entry)) }];
      }),
    ),
    cases: packet.cases.map((row) => {
      const transformed = transformSync(row.source, {
        configFile: false,
        babelrc: false,
        sourceMaps: true,
        filename: `${row.id}.jsx`,
        sourceFileName: `${row.id}.jsx`,
        plugins: [[jsx.default ?? jsx, { optimize: false }]],
      });
      assert.equal(transformed.code, row.reference);
      assert.deepEqual(transformed.map.sourcesContent, [row.source]);
      const parsed: unknown = parseSync(row.source, {
        configFile: false,
        babelrc: false,
        plugins: [jsx.default ?? jsx],
      });
      return {
        ...row,
        originalBase64: Buffer.from(row.source).toString("base64"),
        originalSha256: hash(row.source),
        positions: originalPositions(parsed, row.source),
        map: transformed.map,
      };
    }),
  };
}
