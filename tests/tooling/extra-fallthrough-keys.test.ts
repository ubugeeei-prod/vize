import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import ts from "../../cli/npm/vize/node_modules/typescript/lib/typescript.js";

import {
  beforeExtraFallthroughKeys,
  beforeExtraFallthroughKeysIn,
} from "../../.x/support/compat/content-mapper/extra-fallthrough-keys-transition.ts";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";

const read = (path: string) => readFileSync(recordedSource(path), "utf8");
const record = JSON.parse(read("tests/_fixtures/tooling/extra-fallthrough-keys.json")) as {
  files: { path: string; before: { sha256: string } }[];
};

test("every SDK entry and the batch preamble export the same $ExtraFallthroughKeys walk", () => {
  const canonical = read(
    "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  );
  assert.equal(canonical.split("export type $ExtraFallthroughKeys<C> =").length, 2);
  for (const entry of [
    "cli/npm/vize/virtual-ts.d.ts",
    "cli/npm/vize/virtual-ts.d.mts",
    "cli/npm/vize/virtual-ts.d.cts",
  ]) {
    const sdk = read(entry);
    assert.equal(sdk.split("export type $ExtraFallthroughKeys<C> =").length, 2, entry);
  }
});

test("the recorded transition removes exactly the added walk from every recorded source", () => {
  for (const file of record.files) {
    const current = read(file.path);
    const previous = beforeExtraFallthroughKeys(file.path, current);
    assert.notEqual(previous, current, file.path);
    assert.equal(previous.includes("$ExtraFallthroughKeys"), false, file.path);
    assert.equal(beforeExtraFallthroughKeys(file.path, previous), previous);
  }
  assert.equal(beforeExtraFallthroughKeysIn("unrelated"), "unrelated");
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

test("the batch and SDK walks produce the same key sets", () => {
  const canonical = declaration(
    read("crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt"),
    "$ExtraFallthroughKeys",
  );
  const sdkGlobal = declaration(
    read("cli/npm/vize/virtual-ts-globals.d.ts"),
    "$ExtraFallthroughKeysOf",
  );
  const sdkExports = [
    "cli/npm/vize/virtual-ts.d.ts",
    "cli/npm/vize/virtual-ts.d.mts",
    "cli/npm/vize/virtual-ts.d.cts",
  ].map((entry) => declaration(read(entry), "$ExtraFallthroughKeys"));
  assert.equal(new Set(sdkExports).size, 1);
  // `$FallthroughProps<C>` is the identity here, so each case passes the
  // fallthrough surface directly. The attribute stand-in carries plain,
  // kebab and camel names plus the `data-*` pattern of the real global union.
  const probe = [
    "type $FallthroughProps<C> = C;",
    'type $ComponentGlobalHtmlAttrs = { id?: unknown; title?: unknown; "aria-label"?: unknown; ariaLabel?: unknown } & { [K in `data-${string}`]?: unknown };',
    canonical.replace("$ExtraFallthroughKeys<", "Canonical<"),
    sdkGlobal,
    sdkExports[0]!.replace("$ExtraFallthroughKeys<", "Sdk<"),
    "type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;",
    "type Custom = { custom?: string; other: number };",
    'type Native = { id?: string; title?: string; "aria-label"?: string; "data-row"?: string };',
    'type Mixed = { id?: string; custom: boolean; "data-row"?: string; 0?: string };',
    "type Indexed = { [key: string]: unknown; custom: boolean; id?: string };",
    "type NumberIndexed = { [key: number]: unknown; custom: boolean };",
    'const custom: [Same<Canonical<Custom>, Sdk<Custom>>, Same<Sdk<Custom>, "custom" | "other">] = [true, true];',
    "const native: [Same<Canonical<Native>, Sdk<Native>>, Same<Sdk<Native>, never>] = [true, true];",
    'const mixed: [Same<Canonical<Mixed>, Sdk<Mixed>>, Same<Sdk<Mixed>, "custom" | 0>] = [true, true];',
    'const indexed: [Same<Canonical<Indexed>, Sdk<Indexed>>, Same<Sdk<Indexed>, "custom">] = [true, true];',
    'const numberIndexed: [Same<Canonical<NumberIndexed>, Sdk<NumberIndexed>>, Same<Sdk<NumberIndexed>, number | "custom">] = [true, true];',
    "const empty: [Same<Canonical<{}>, Sdk<{}>>, Same<Sdk<{}>, never>] = [true, true];",
    "export { custom, native, mixed, indexed, numberIndexed, empty };",
  ].join("\n");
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
  const diagnostics = ts
    .getPreEmitDiagnostics(program, program.getSourceFile("/probe.ts"))
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
  assert.deepEqual(diagnostics, [], probe);
});
