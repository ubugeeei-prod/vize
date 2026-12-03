/** Pinned Babel/Vue characterization of original classic callback ownership. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { classicMapScopeInputs } from "./jsx-classic-map-scope-cases.ts";
import { captureAdditionalComponentPolicies } from "./jsx-component-reference-contract.ts";

const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const { transformSync, parseSync } = require("@babel/core");
const jsx = require("@vue/babel-plugin-jsx");
const babelRequire = createRequire(require.resolve("@babel/core"));
export const classicMapHash = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const observedTypes = new Set([
  "CallExpression",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ThisExpression",
  "MetaProperty",
  "Identifier",
  "JSXElement",
  "JSXExpressionContainer",
]);

function positions(value: unknown, source: string) {
  const rows: {
    type: string;
    name: string | null;
    start: number;
    end: number;
    byteStart: number;
    byteEnd: number;
    originalBase64: string;
    location: unknown;
  }[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const child of value) visit(child);
      return;
    }
    if (value === null || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (observedTypes.has(String(node.type))) {
      assert(typeof node.start === "number" && typeof node.end === "number");
      const start = node.start,
        end = node.end;
      rows.push({
        type: String(node.type),
        name: typeof node.name === "string" ? node.name : null,
        start,
        end,
        byteStart: Buffer.byteLength(source.slice(0, start)),
        byteEnd: Buffer.byteLength(source.slice(0, end)),
        originalBase64: Buffer.from(source.slice(start, end)).toString("base64"),
        location: node.loc,
      });
    }
    for (const [key, child] of Object.entries(node))
      if (
        ![
          "loc",
          "extra",
          "comments",
          "leadingComments",
          "trailingComments",
          "innerComments",
        ].includes(key)
      )
        visit(child);
  };
  visit(value);
  return rows;
}

export async function captureClassicMapScopeReference() {
  for (const [name, version, expected] of [
    ["@babel/core", "7.29.0", "654e6ae513022a874ae8d90b182e260a683abaf23b43a33f66ed069c34232401"],
    [
      "@babel/parser",
      "7.29.13",
      "bbaec7d93960c5412b3aebdd1320fcf3d30cc2852439c35e80fdca43a93dc1fa",
    ],
    [
      "@vue/babel-plugin-jsx",
      "2.0.1",
      "9f8316f73637dd06b48e4f8ab0c17170af3b3ec1a6500967ed4965b6fb035c7f",
    ],
  ]) {
    const provider = name === "@babel/parser" ? babelRequire : require;
    assert.equal(provider(name + "/package.json").version, version);
    assert.equal(classicMapHash(fs.readFileSync(provider.resolve(name!))), expected);
  }
  const packet = await captureAdditionalComponentPolicies(classicMapScopeInputs);
  assert.deepEqual(packet.versions, { babel: "7.29.0", jsx: "2.0.1", vue: "3.6.0-rc.10" });
  return {
    ...packet,
    schema: "vize.jsx-classic-map-scope-reference/v1",
    scope:
      "Original Babel and pinned Vue only; no Vize invocation, current-producer qualification, native backend, performance or completion credit",
    providers: Object.fromEntries(
      ["@babel/core", "@babel/parser", "@vue/babel-plugin-jsx"].map((name) => {
        const provider = name === "@babel/parser" ? babelRequire : require;
        const entry = provider.resolve(name);
        return [
          name,
          {
            version: provider(name + "/package.json").version as string,
            sha256: classicMapHash(fs.readFileSync(entry)),
          },
        ];
      }),
    ),
    cases: packet.cases.map((row) => {
      const transformed = transformSync(row.source, {
        configFile: false,
        babelrc: false,
        sourceMaps: true,
        filename: row.id + ".jsx",
        sourceFileName: row.id + ".jsx",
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
        sourceSha256: classicMapHash(row.source),
        originalBase64: Buffer.from(row.source).toString("base64"),
        positions: positions(parsed, row.source),
        map: transformed.map,
      };
    }),
  };
}

export const CLASSIC_MAP_SCOPE_REFERENCE_SHA256 =
  "c560d1869def906a9395d55017b6cc262a48e6bc2104fd191b8ec0c84d8d8e90";
export function authenticateClassicMapScopeReference(bytes: Uint8Array) {
  assert.equal(
    classicMapHash(bytes),
    CLASSIC_MAP_SCOPE_REFERENCE_SHA256,
    "original classic map reference custody",
  );
  return JSON.parse(Buffer.from(bytes).toString("utf8")) as Awaited<
    ReturnType<typeof captureClassicMapScopeReference>
  >;
}
export function readClassicMapScopeReference() {
  return authenticateClassicMapScopeReference(
    fs.readFileSync(
      new URL(
        "../../_fixtures/differential/jsx/classic-map-scope-reference-20261203.json",
        import.meta.url,
      ),
    ),
  );
}
