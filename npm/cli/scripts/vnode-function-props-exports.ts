/** Synchronize callable props without changing the SDK's private key policy. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { format } from "oxfmt";
import ts from "typescript";

const library = "$IsLibraryGenericExport";
const callable = "$UsesCallableProps";
const checker = "$PropChecker";
const factory = "$CallablePropsResolver";
const resolver = "$PropsResolverFor";
const ownedAliases = [callable, factory, resolver];
const printer = ts.createPrinter({ removeComments: true });

function aliases(text: string, label: string) {
  const source = ts.createSourceFile(label, text, ts.ScriptTarget.Latest, true) as ts.SourceFile & {
    parseDiagnostics: readonly ts.Diagnostic[];
  };
  assert.deepEqual(source.parseDiagnostics, [], `${label} syntax`);
  const declarations = new Map<string, ts.TypeAliasDeclaration>();
  function visit(node: ts.Node) {
    if (
      ts.isTypeAliasDeclaration(node) &&
      [library, checker, ...ownedAliases].includes(node.name.text)
    ) {
      assert.ok(!declarations.has(node.name.text), `${label} unique ${node.name.text}`);
      declarations.set(node.name.text, node);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  function required(name: string) {
    const node = declarations.get(name);
    assert.ok(node, `${label} requires ${name}`);
    return node;
  }
  return { source, declarations, required };
}

function identity(node: ts.TypeAliasDeclaration, source: ts.SourceFile) {
  const normalized = ts.transform(node, [
    (context) => {
      const visit: ts.Visitor = (current) =>
        ts.isParenthesizedTypeNode(current)
          ? ts.visitNode(current.type, visit)
          : ts.isStringLiteral(current)
            ? context.factory.createStringLiteral(current.text)
            : ts.visitEachChild(current, visit, context);
      return (current) => ts.visitNode(current, visit) as ts.TypeAliasDeclaration;
    },
  ]);
  try {
    return printer.printNode(ts.EmitHint.Unspecified, normalized.transformed[0]!, source);
  } finally {
    normalized.dispose();
  }
}

/** Add the canonical predicate, preserving every other byte of the public checker. */
export async function vnodeFunctionPropsExports(
  root: string,
  pending: ReadonlyMap<string, string>,
) {
  const read = (file: string) => pending.get(file) ?? readFileSync(path.join(root, file), "utf8");
  const original = readFileSync(
    path.join(root, "tests/_fixtures/tooling/vnode-function-props/before/virtual-ts.d.ts.txt"),
    "utf8",
  );
  assert.equal(
    createHash("sha256").update(original).digest("hex"),
    "bf2d5946fe5c9a1e16f3b25be77e9fe967759ebeb8c9c5f186193b723776e53c",
    "complete original SDK image",
  );
  const before = aliases(original, "frozen SDK before callable props");
  const predecessorText = readFileSync(
    path.join(
      root,
      "tests/_fixtures/tooling/vnode-function-props-context/before/virtual-ts.d.ts.txt",
    ),
    "utf8",
  );
  assert.equal(
    createHash("sha256").update(predecessorText).digest("hex"),
    "cf9b1a99472eaf9b88fabc92f0814fa35685430b621d1a3e08121a66d3efd9d2",
    "complete initial callable SDK image",
  );
  const predecessor = aliases(predecessorText, "frozen SDK before owned callback context");
  const explicitOwnerText = readFileSync(
    path.join(root, "tests/_fixtures/tooling/vnode-explicit-resolver/before/virtual-ts.d.ts.txt"),
    "utf8",
  );
  assert.equal(
    createHash("sha256").update(explicitOwnerText).digest("hex"),
    "fe818ab72d787f3735cf9da198876d14dbad4c2d2032c728e7389aac20430df9",
    "complete SDK before explicit callback owner priority",
  );
  const explicitOwner = aliases(explicitOwnerText, "frozen SDK before explicit owner priority");
  const canonical = aliases(
    read("crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt"),
    "canonical component checks",
  );
  assert.equal(
    identity(canonical.required(library), canonical.source),
    identity(before.required(library), before.source),
    "the library/context predicate must remain unchanged",
  );
  const oldChecker = before.required(checker).getText(before.source);
  const oldReference = `${library}<C>`;
  assert.equal(oldChecker.split(oldReference).length, 2, "one original props predicate");
  const newChecker = oldChecker.replace(oldReference, `${callable}<C>`);
  const added = new Map<string, string>();
  for (const name of ownedAliases) {
    const formatted = await format(
      "virtual-ts.d.ts",
      canonical.required(name).getText(canonical.source) + "\n",
      { printWidth: 100 },
    );
    assert.deepEqual(formatted.errors, []);
    added.set(name, formatted.code.trimEnd());
  }
  const outputs = new Map<string, string>();
  for (const extension of ["ts", "mts", "cts"]) {
    const file = `npm/cli/virtual-ts.d.${extension}`;
    const text = read(file);
    const current = aliases(text, file);
    assert.equal(
      identity(current.required(library), current.source),
      identity(before.required(library), before.source),
      `${file} library/context predicate`,
    );
    const currentChecker = current.required(checker);
    const checkerText = currentChecker.getText(current.source);
    assert.ok(
      checkerText === oldChecker || checkerText === newChecker,
      `${file} unknown complete checker drift`,
    );
    const edits = [
      { start: currentChecker.getStart(current.source), end: currentChecker.end, text: newChecker },
    ];
    const missing: string[] = [];
    for (const name of ownedAliases) {
      const next = added.get(name)!;
      const existing = current.declarations.get(name);
      if (existing) {
        const text = existing.getText(current.source);
        const old = predecessor.declarations.get(name)?.getText(predecessor.source);
        const oldOwner = explicitOwner.declarations.get(name)?.getText(explicitOwner.source);
        assert.ok(
          text === next ||
            (name === callable && (text === old || text === oldOwner)) ||
            (name === resolver && text === oldOwner),
          `${file} unknown ${name} callable props`,
        );
        edits.push({ start: existing.getStart(current.source), end: existing.end, text: next });
      } else {
        missing.push(next);
      }
    }
    if (missing.length) {
      const end = Math.max(
        current.required(library).end,
        ...ownedAliases.map((name) => current.declarations.get(name)?.end ?? 0),
      );
      edits.push({ start: end, end, text: "\n" + missing.join("\n") });
    }
    let result = text;
    for (const edit of edits.sort((left, right) => right.start - left.start))
      result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
    outputs.set(file, result);
  }
  return outputs;
}
