/** Keep the unpublished component-usage machinery in a source-owned private leaf. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { format } from "oxfmt";

const names = [
  "$PublicInstanceProps",
  "$ComponentPublicOverloads",
  "$FinitePropKeys",
  "$StaticRawKeys",
  "$ComponentSourcePropKeys",
  "$SetupPropKeys",
  "$AdditionalComponentProps",
  "$ExpandedComponentUsageProps",
  "$ComponentUsageProps",
];
const leaves = [
  "npm/cli/virtual-ts-component-props.d.ts",
  "npm/cli/virtual-ts-component-props.d.cts",
];
const namespace = (extension: string) =>
  `import * as __vizeUsage from "./virtual-ts-component-props.${extension === "cts" ? "cjs" : "js"}";`;
// Import-equals preserves the complete original default and its type identity.
// These are declarations only; neither edge introduces a JavaScript dependency.
const forward = "export import $ComponentUsageProps = __vizeUsage.$ComponentUsageProps;";
const familyComment =
  "// Per-usage aliases over `typeof Component`; `NoInfer<C>` and `keyof (C & {})` keep them non-distributive.\n";

function aliases(text: string, label: string) {
  const source = ts.createSourceFile(label, text, ts.ScriptTarget.Latest, true) as ts.SourceFile & {
    parseDiagnostics: readonly ts.Diagnostic[];
  };
  assert.deepEqual(source.parseDiagnostics, [], `${label} syntax`);
  const found: ts.TypeAliasDeclaration[] = [];
  function visit(node: ts.Node) {
    if (ts.isTypeAliasDeclaration(node) && names.includes(node.name.text)) found.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(new Set(found.map((node) => node.name.text)).size, found.length, label);
  return { source, found };
}

const printer = ts.createPrinter({ removeComments: true });
function identity(node: ts.TypeAliasDeclaration, source: ts.SourceFile): string {
  const normalized = ts.transform(node, [
    (context) => {
      const visit: ts.Visitor = (current) =>
        ts.isParenthesizedTypeNode(current)
          ? ts.visitNode(current.type, visit)
          : ts.visitEachChild(current, visit, context);
      return (current) => ts.visitNode(current, visit) as ts.TypeAliasDeclaration;
    },
  ]);
  try {
    return printer
      .printNode(ts.EmitHint.Unspecified, normalized.transformed[0]!, source)
      .replace(/^export\s+/u, "");
  } finally {
    normalized.dispose();
  }
}

export async function componentUsageExports(
  root: string,
  pending: ReadonlyMap<string, string>,
): Promise<Map<string, string>> {
  const read = (file: string) => pending.get(file) ?? readFileSync(path.join(root, file), "utf8");
  const canonical = aliases(
    read("crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt"),
    "canonical component usage",
  );
  assert.deepEqual(
    canonical.found.map((node) => node.name.text),
    names,
  );
  assert.deepEqual(
    canonical.found.at(-1)!.typeParameters!.map((parameter) => parameter.name.text),
    ["C", "__P"],
  );
  const generated = await format(
    "virtual-ts-component-props.d.ts",
    [
      "// Generated from the canonical component-usage helpers. Do not edit.",
      'import type { IsAny as $IsAny, $ComponentRawProps } from "./virtual-ts.js" with { "resolution-mode": "import" };',
      "",
      familyComment.trimEnd(),
      ...canonical.found.map((node) => node.getText(canonical.source).replace(/^export\s+/u, "")),
      "export { $ComponentUsageProps };",
      "",
    ].join("\n"),
    { printWidth: 100 },
  );
  assert.deepEqual(generated.errors, []);
  const outputs = new Map<string, string>();
  for (const leaf of leaves) {
    if (pending.has(leaf) || existsSync(path.join(root, leaf)))
      assert.equal(read(leaf), generated.code, "refuse an unknown private component-usage leaf");
    outputs.set(leaf, generated.code);
  }
  for (const extension of ["ts", "mts", "cts"]) {
    const file = `npm/cli/virtual-ts.d.${extension}`;
    const text = read(file);
    const current = aliases(text, file);
    let updated: string;
    if (current.found.length > 0) {
      assert.deepEqual(
        current.found.map((node) => node.name.text),
        names,
      );
      for (let index = 0; index < current.found.length; index++) {
        const node = current.found[index]!;
        assert.equal(
          identity(node, current.source),
          identity(canonical.found[index]!, canonical.source),
        );
        if (index > 0)
          assert.equal(
            current.source.statements.indexOf(node),
            current.source.statements.indexOf(current.found[index - 1]!) + 1,
            "the complete private family must be adjacent",
          );
      }
      updated =
        text.slice(0, current.found[0]!.getStart(current.source)) +
        namespace(extension) +
        "\n" +
        forward +
        text.slice(current.found.at(-1)!.end);
      assert.equal(updated.split(familyComment).length, 2, "the moved family keeps one heading");
      updated = updated.replace(familyComment, "");
    } else {
      // The first layout used the ESM leaf for every frontend. Node16 needs
      // its CommonJS declaration peer even though neither file emits runtime JS.
      const previous = namespace("ts");
      updated = extension === "cts" ? text.replace(previous, namespace(extension)) : text;
      assert.equal(
        updated.split(namespace(extension)).length,
        2,
        "one private leaf namespace import",
      );
      assert.equal(text.split(forward).length, 2, "one unchanged public type alias");
    }
    const parsed = ts.createSourceFile(file, updated, ts.ScriptTarget.Latest, true);
    assert.equal(
      parsed.statements.some(ts.isExportDeclaration),
      false,
      "root declarations retain their pre-existing ambient implicit exports",
    );
    outputs.set(file, updated);
  }
  return outputs;
}
