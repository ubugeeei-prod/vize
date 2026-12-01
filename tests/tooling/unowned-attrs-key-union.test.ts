import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import ts from "../../npm/cli/node_modules/typescript/lib/typescript.js";

import {
  beforeUnownedAttrsKeyUnion,
  beforeUnownedAttrsKeyUnionIn,
} from "../../tools/support/compat/content-mapper/unowned-attrs-key-union-transition.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const record = JSON.parse(read("tests/_fixtures/tooling/unowned-attrs-key-union.json")) as {
  files: { path: string }[];
};
const helpersPath = "crates/vize_canon/src/virtual_ts/component_prop_helpers.txt";
const globalsPath = "npm/cli/virtual-ts-globals.d.ts";

test("the recorded transition restores the remapping body in every recorded source", () => {
  for (const file of record.files) {
    const current = read(file.path);
    const previous = beforeUnownedAttrsKeyUnion(file.path, current);
    assert.notEqual(previous, current, file.path);
    assert.equal(previous.includes("$UnownedAttrKept"), false, file.path);
    assert.equal(beforeUnownedAttrsKeyUnion(file.path, previous), previous);
  }
  assert.equal(beforeUnownedAttrsKeyUnionIn("unrelated"), "unrelated");
});

/** One alias declaration statement, by name, from a declaration source. */
function declaration(source: string, name: string): string {
  const parsed = ts.createSourceFile("helpers.d.ts", source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === name)
      found.push(node.getText(parsed));
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  assert.equal(found.length, 1, name);
  return found[0]!.replace(/^export\s+/u, "");
}

/** Check a probe program; returns its diagnostics as flattened text. */
function check(probe: string): string[] {
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    lib: ["lib.esnext.d.ts"],
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (file, language, ...rest) =>
    file === "/probe.ts"
      ? ts.createSourceFile(file, probe, language, true)
      : original(file, language, ...rest);
  const program = ts.createProgram(["/probe.ts"], options, host);
  return ts
    .getPreEmitDiagnostics(program, program.getSourceFile("/probe.ts"))
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
}

// The owned-key helpers, with Vue's public input props as a stand-in.
const helpers = () => {
  const current = read(helpersPath);
  const previous = beforeUnownedAttrsKeyUnion(helpersPath, current);
  return [
    "type $IsAny<T> = 0 extends (1 & T) ? true : false;",
    "type $PublicComponentInputProps = { key?: PropertyKey; ref?: unknown; class?: unknown; style?: unknown };",
    declaration(current, "$ComponentMetadataKeys"),
    declaration(current, "$ComponentOwnKeys"),
    declaration(previous, "$UnownedComponentAttrs").replace("$UnownedComponentAttrs<", "Previous<"),
    declaration(current, "$UnownedComponentAttrs").replace("$UnownedComponentAttrs<", "Canonical<"),
    declaration(current, "$UnownedAttrKept"),
    declaration(read(globalsPath), "$UnownedComponentAttrs")
      .replace("$UnownedComponentAttrs<", "Sdk<")
      .replaceAll("$UnownedAttrKept<", "SdkPick<"),
    declaration(read(globalsPath), "$UnownedAttrKept").replace("$UnownedAttrKept<", "SdkPick<"),
    "declare const sym: unique symbol;",
    'type Native = { id?: string; title?: string; readonly tabindex?: number; "aria-label"?: string; onClick?: (e: unknown) => void; class?: string; style?: string; value: string | undefined; checked: boolean };',
    "type Props = { value: string; label?: string };",
    "type Emits = { onChange?: () => void };",
    "type Pattern = { [k: `data-${string}`]: string; id?: string; class?: string };",
    "type StringIndexed = { [k: string]: unknown; id?: string; value: number };",
    "type NumberIndexed = { [k: number]: string; length: number; value: string };",
    "type SymbolKeys = { [sym]: number; id?: string; value: string };",
    "type Union = { a?: string; value: number } | { b: boolean; class?: string };",
    "type Modifiers = { a?: string | undefined; b?: number; readonly c: boolean };",
  ];
};
const cases = [
  "Partial<Native>, Props, Emits",
  "Native, Props, {}",
  "Record<string, unknown>, Props, {}",
  "Pattern, Props, {}",
  "StringIndexed, Props, {}",
  "NumberIndexed, Props, {}",
  "SymbolKeys, Props, {}",
  "Union, Props, {}",
  "Modifiers, {}, {}",
  "any, Props, {}",
  "unknown, Props, {}",
  "null | undefined, Props, {}",
  "{}, Props, {}",
  "Partial<Native> | undefined, Props, any",
];

test("the helper and SDK bodies equal the remapping body on every surface", () => {
  const probe = [
    ...helpers(),
    "type Same<A, B> = (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;",
    ...cases.map(
      (args, index) =>
        `export const same${index}: [Same<Previous<${args}>, Canonical<${args}>>, Same<Previous<${args}>, Sdk<${args}>>, Same<keyof Previous<${args}>, keyof Canonical<${args}>>] = [true, true, true];`,
    ),
  ].join("\n");
  assert.deepEqual(check(probe), [], probe);
});

/**
 * A message with the printed object's members in name order. TypeScript 7
 * hosts (tsgo, tsrs) print them in that order; this JavaScript checker prints
 * them in key-creation order.
 */
function membersInNameOrder(message: string): string {
  return message.replace(/type '\{ (.*) \}'/u, (_, members: string) => {
    const sorted = members
      .split("; ")
      .map((member) => member.replace(/;$/u, ""))
      .sort();
    return `type '{ ${sorted.join("; ")}; }'`;
  });
}

test("assignments report the same messages through either body", () => {
  const usages = (alias: string) => [
    `export const native: ${alias}<Partial<Native>, Props, Emits> = { id: 1 };`,
    `export const required: ${alias}<Native, Props, {}> = { id: "x" };`,
    `export const extra: ${alias}<Modifiers, {}, {}> = { zz: 1 };`,
  ];
  const messages = (alias: string) =>
    check([...helpers(), ...usages(alias)].join("\n")).map(membersInNameOrder);
  const previous = messages("Previous");
  assert.equal(previous.length, 3);
  assert.deepEqual(messages("Canonical"), previous);
  assert.deepEqual(messages("Sdk"), previous);
});
