/** Relocate six closed callable-props aliases without changing their types. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { vnodeFunctionPropsExports } from "./vnode-function-props-exports.ts";

export const callablePropsNames = [
  "$IsLibraryGenericExport",
  "$UsesCallableProps",
  "$PropsResolver",
  "$CallablePropsResolver",
  "$PropsResolverFor",
  "$ResolvedContextProps",
] as const;
export const callablePropsLeaf = "npm/cli/virtual-ts-props.d.ts";
const namespace = "__vizeProps";
const leafImport =
  'import type * as __vizeProps from "./virtual-ts-props.js" with { "resolution-mode": "import" };\n';
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

export function callablePropsLayout(inline: string) {
  assert.equal(
    digest(inline),
    "10a7d9d95abf1dfa5be30f2e27b330f5295991dc61c439dcd673fd6f7efd31f0",
    "complete3a55 SDK image before layout",
  );
  const source = ts.createSourceFile("virtual-ts.d.ts", inline, ts.ScriptTarget.Latest, true);
  const declarations = callablePropsNames.map((name) => {
    const nodes = source.statements.filter(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) && node.name.text === name,
    );
    assert.equal(nodes.length, 1, `one ${name}`);
    return nodes[0]!;
  });
  const leaf = [
    "// Internal callable-props declarations shared by the public SDK entries.",
    ...declarations.map((node) => node.getText(source)),
    "",
  ].join("\n");
  const edits = declarations.map((node) => {
    const parameters = node.typeParameters?.map((parameter) => parameter.name.text) ?? [];
    const args = parameters.length ? `<${parameters.join(", ")}>` : "";
    return {
      start: node.getStart(source),
      end: node.end,
      text: `export type ${node.name.text}${args} = ${namespace}.${node.name.text}${args};`,
    };
  });
  let forwarded = inline;
  for (const edit of edits.sort((left, right) => right.start - left.start))
    forwarded = forwarded.slice(0, edit.start) + edit.text + forwarded.slice(edit.end);
  return { inline, forwarded: leafImport + forwarded, leaf };
}

/** Expand only the complete known layout before the established semantic generator. */
export async function callablePropsLeafExports(root: string, pending: ReadonlyMap<string, string>) {
  const read = (file: string) => pending.get(file) ?? readFileSync(path.join(root, file), "utf8");
  const inline = readFileSync(
    path.join(root, "tests/_fixtures/tooling/vnode-function-props-leaf/before/virtual-ts.d.ts.txt"),
    "utf8",
  );
  const layout = callablePropsLayout(inline);
  if (pending.has(callablePropsLeaf) || existsSync(path.join(root, callablePropsLeaf)))
    assert.equal(read(callablePropsLeaf), layout.leaf, "unknown private callable-props leaf drift");
  const expanded = new Map(pending);
  for (const suffix of ["ts", "mts", "cts"]) {
    const file = `npm/cli/virtual-ts.d.${suffix}`,
      current = read(file);
    if (current.includes(namespace)) {
      assert.equal(current, layout.forwarded, `${file} unknown complete forwarded layout`);
      expanded.set(file, inline);
    }
  }
  const generated = await vnodeFunctionPropsExports(root, expanded);
  const outputs = new Map<string, string>();
  for (const [file, contents] of generated) {
    assert.equal(contents, inline, `${file} semantic source drift needs independent custody`);
    outputs.set(file, layout.forwarded);
  }
  outputs.set(callablePropsLeaf, layout.leaf);
  return outputs;
}
