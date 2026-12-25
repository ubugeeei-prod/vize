// Execute complete source-built two-lane SSR packets against pinned Vue results.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";
import { gzipSync, gunzipSync } from "node:zlib";

type Context = Record<string, unknown>;
type Render = (
  context: Context,
  push: (chunk: string) => void,
  parent: unknown,
  attrs: Context,
) => void;
type Case = { id: string; source: string };
type Packet = { code: string; preamble: string; map: unknown; diagnostics: unknown[] };
type Row = Case & {
  lane: string[];
  repeatedLane: string[];
  selected: Packet;
  legacy: Packet;
  repeated: Packet;
  repeatedLegacy: Packet;
};
type Reference = Case & { options: Record<string, unknown>; completePacket: unknown; code: string };
type CompilerError = { code: number; message: string; loc: unknown };
type Compiler = { compile: (source: string, options: Record<string, unknown>) => { code: string } };
type Manifest = {
  runId: number;
  observerHead: string;
  files: { path: string; bytes: number; sha256: string }[];
};
type Comparison = {
  version: string;
  id: string;
  context: Context;
  expected: string;
  actual: Record<string, string>;
};

const fixture = new URL(
  "../../_fixtures/differential/compiler/ssr-static-selected/",
  import.meta.url,
);
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const read = (name: string) => readFileSync(new URL(name, fixture));
const json = <T>(name: string): T => JSON.parse(read(name).toString("utf8")) as T;
const fromUi = createRequire(new URL("../../../ui/core/package.json", import.meta.url));
const fromTests = createRequire(new URL("../../package.json", import.meta.url));
const { parse } = fromTests("@babel/parser") as typeof import("@babel/parser");
const original = json<Case[]>("original-cases.json");
const additional = json<Case[]>("additional-cases.json");
const cases = [...original, ...additional];
const mode = process.argv[3] ?? "";
const evidence: {
  mode: string;
  fullPacketOracle: string;
  stage: string;
  errors: Record<string, unknown>[];
  comparisons: number;
  process?: Record<string, unknown>;
  inputSha256?: string;
  stock: {
    version: string;
    id: string;
    completePacketSha256: string;
    completePacketGzipBase64: string;
  }[];
  rows: Comparison[];
} = {
  mode,
  fullPacketOracle:
    mode === "development" ? "frozen-nonproduction" : "observed-production-without-ast-oracle",
  stage: "startup",
  errors: [],
  comparisons: 0,
  stock: [],
  rows: [],
};

// Retain all own public data, including symbols, reference identity, ordered
// Sets/Maps, undefined and property descriptors. Refuse unexpected functions.
function encode(root: unknown): unknown {
  const seen = new Map<object | symbol, number>();
  let next = 1;
  function value(v: unknown): unknown {
    if (v === undefined) return { $type: "undefined" };
    if (typeof v === "bigint") return { $type: "bigint", value: String(v) };
    if (typeof v === "number" && (!Number.isFinite(v) || Object.is(v, -0)))
      return { $type: "number", value: Object.is(v, -0) ? "-0" : String(v) };
    if (v === null || !["object", "symbol", "function"].includes(typeof v)) return v;
    const identity = v as object | symbol;
    if (seen.has(identity)) return { $ref: seen.get(identity) };
    const id = next++;
    seen.set(identity, id);
    if (typeof v === "symbol")
      return {
        $id: id,
        $type: "symbol",
        key: Symbol.keyFor(v) ?? null,
        description: v.description ?? null,
      };
    assert.notEqual(typeof v, "function", "unexpected function in public compiler Result");
    const record: Record<string, unknown> = {
      $id: id,
      $type:
        v instanceof Set ? "set" : v instanceof Map ? "map" : Array.isArray(v) ? "array" : "object",
      constructor: Object.getPrototypeOf(v)?.constructor?.name ?? null,
    };
    if (v instanceof Set) record.values = [...(v as Set<unknown>)].map(value);
    if (v instanceof Map)
      record.entries = [...(v as Map<unknown, unknown>)].map(([key, item]) => [
        value(key),
        value(item),
      ]);
    record.properties = Reflect.ownKeys(v as object).map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(v, key);
      assert(descriptor);
      assert(Object.hasOwn(descriptor, "value"), "unexpected public accessor");
      return {
        key: value(key),
        enumerable: descriptor.enumerable,
        configurable: descriptor.configurable,
        writable: descriptor.writable,
        value: value(descriptor.value),
      };
    });
    return record;
  }
  return value(root);
}

function native(packet: Packet, require: NodeJS.Require): Render {
  assert.deepEqual(Object.keys(packet).sort(), ["code", "diagnostics", "map", "preamble"]);
  assert.deepEqual(packet.diagnostics, []);
  assert.equal(packet.map, null);
  let cursor = 0;
  let preamble = "";
  for (const node of parse(packet.preamble, { sourceType: "module" }).program.body) {
    assert(node.type === "ImportDeclaration");
    assert(node.start !== null && node.start !== undefined);
    assert(node.end !== null && node.end !== undefined);
    assert(["vue", "@vue/server-renderer", "vue/server-renderer"].includes(node.source.value));
    const fields = node.specifiers.map((specifier) => {
      assert(specifier.type === "ImportSpecifier");
      assert(specifier.imported.type === "Identifier");
      return `${specifier.imported.name}: ${specifier.local.name}`;
    });
    preamble += packet.preamble.slice(cursor, node.start);
    preamble += `const {${fields.join(", ")}} = _require(${JSON.stringify(node.source.value)});`;
    cursor = node.end;
  }
  preamble += packet.preamble.slice(cursor);
  return compileFunction(`${preamble}\n${packet.code}\nreturn ssrRender;`, ["_require"])(
    require,
  ) as Render;
}

function render(fn: Render, context: Context): string {
  const chunks: string[] = [];
  fn(
    context,
    (chunk) => {
      assert.equal(typeof chunk, "string");
      chunks.push(chunk);
    },
    null,
    {},
  );
  return chunks.join("");
}

function contexts(id: string): Context[] {
  const common = {
    x: "a",
    item: "a",
    forced: false,
    ok: true,
    items: ["a"],
    props: {},
    attr: "title",
    attrValue: "<title>",
  };
  if (id === "loop-selected")
    return [
      {
        ...common,
        items: [
          { id: "a", label: "A" },
          { id: "b", label: "<B>" },
        ],
      },
      {
        ...common,
        x: "b",
        items: [
          { id: "a", label: "A" },
          { id: "b", label: "<B>" },
        ],
      },
      { ...common, items: [] },
    ];
  return [
    common,
    { ...common, x: "b", item: "b", items: ["b"] },
    { ...common, x: null, items: [], props: { selected: false } },
    { ...common, x: ["a"], items: ["a", "b"], props: { selected: true, value: "b" } },
    { ...common, x: ["b"], items: [], attr: "selected", attrValue: false },
    { ...common, x: "a", forced: true, ok: false, props: { title: "<T>" } },
    { ...common, x: "b", forced: true, ok: false, attr: "selected", attrValue: true },
  ];
}

try {
  assert.ok(mode === "development" || mode === "production", "explicit runtime mode");
  assert.equal(process.env.NODE_ENV, mode);
  evidence.process = {
    pid: process.pid,
    execPath: process.execPath,
    version: process.version,
    executableSha256: hash(readFileSync(process.execPath)),
  };
  const manifest = json<Manifest>("manifest.json");
  for (const file of manifest.files) {
    const bytes = read(file.path);
    assert.equal(bytes.length, file.bytes);
    assert.equal(hash(bytes), file.sha256, file.path);
  }
  assert.equal(manifest.runId, 47445329410);
  assert.equal(manifest.observerHead, "b5ecbd1f329a5ac9522ecd42633a689b9141e77a");
  assert.equal(original.length, 14);
  assert.equal(additional.length, 8);
  const input = readFileSync(process.argv[2]);
  evidence.inputSha256 = hash(input);
  const rows = JSON.parse(input.toString("utf8")) as Row[];
  assert.deepEqual(
    rows.map(({ id, source }) => ({ id, source })),
    cases,
  );
  for (const row of rows) {
    assert.deepEqual(row.lane, ["s4"]);
    assert.deepEqual(row.repeatedLane, row.lane);
    assert.deepEqual(row.selected, row.legacy);
    assert.deepEqual(row.selected, row.repeated);
    assert.deepEqual(row.legacy, row.repeatedLegacy);
  }
  for (const [version, dependency] of [
    ["3.5.35", "vue"],
    ["3.6.0-rc.17", "vue-vapor-runtime-supported"],
  ] as const) {
    const require = createRequire(fromUi.resolve(`${dependency}/package.json`));
    const fromServer = createRequire(require.resolve("@vue/server-renderer/package.json"));
    const compiler = fromServer("@vue/compiler-ssr") as Compiler;
    for (const name of ["vue", "@vue/server-renderer"])
      assert.equal(require(`${name}/package.json`).version, version);
    assert.equal(fromServer("@vue/compiler-ssr/package.json").version, version);
    const references = ["original", "additional"].flatMap(
      (prefix) =>
        (
          JSON.parse(gunzipSync(read(`${prefix}-vue-${version}.json.gz`)).toString("utf8")) as {
            rows: Reference[];
          }
        ).rows,
    );
    assert.deepEqual(
      references.map(({ id, source }) => ({ id, source })),
      cases,
    );
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const reference = references[index];
      evidence.stage = `${version}/${row.id}/compile`;
      const errors: CompilerError[] = [];
      const result = compiler.compile(row.source, {
        ...reference.options,
        onError: (error: CompilerError) =>
          errors.push({ code: error.code, message: error.message, loc: error.loc }),
      });
      const complete = encode({ errors, result });
      const serialized = Buffer.from(JSON.stringify(complete));
      evidence.stock.push({
        version,
        id: row.id,
        completePacketSha256: hash(serialized),
        completePacketGzipBase64: gzipSync(serialized).toString("base64"),
      });
      // Frozen packets were produced by the nonproduction public compiler.
      // Production retains its complete observation and checks code + whole HTML.
      if (mode === "development")
        assert.deepEqual(complete, reference.completePacket, "every returned Vue public field");
      assert.deepEqual(errors, []);
      assert.equal(result.code, reference.code);
      const stock = compileFunction(result.code, ["require"])(require) as Render;
      const actual = Object.fromEntries(
        (["selected", "legacy"] as const).map((lane) => [lane, native(row[lane], require)]),
      );
      for (const context of contexts(row.id)) {
        evidence.stage = `${version}/${row.id}/render`;
        const expected = render(stock, context);
        const html = Object.fromEntries(
          Object.entries(actual).map(([lane, fn]) => [lane, render(fn, context)]),
        );
        evidence.rows.push({ version, id: row.id, context, expected, actual: html });
        assert.equal(html.selected, expected, `${version}/${row.id}/selected: whole HTML`);
        assert.equal(html.legacy, expected, `${version}/${row.id}/legacy: whole HTML`);
        evidence.comparisons++;
      }
    }
  }
  assert.equal(evidence.comparisons, 300);
  evidence.stage = "complete";
} catch (error) {
  const record =
    error instanceof Error ? (error as unknown as Record<string, unknown>) : { value: error };
  evidence.errors.push(
    Object.fromEntries(Object.getOwnPropertyNames(record).map((key) => [key, record[key]])),
  );
  process.exitCode = 1;
} finally {
  process.stdout.write(JSON.stringify(evidence) + "\n");
}
