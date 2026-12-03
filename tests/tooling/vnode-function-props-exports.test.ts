import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "../../npm/cli/node_modules/typescript/lib/typescript.js";
import { contentMapperHelperAbi } from "../../npm/cli/scripts/content-mapper-helper-abi.ts";
import { vnodeFunctionPropsExports } from "../../npm/cli/scripts/vnode-function-props-exports.ts";
import { asArray, asRecord, asString, parseJson } from "../../tools/support/json-value.ts";
import {
  beforeVNodeFunctionProps,
  beforeVNodeFunctionPropsIn,
} from "../../tools/support/compat/content-mapper/vnode-function-props-transition.ts";
import { beforeComponentListenerKeysIn } from "../../tools/support/compat/content-mapper/component-listener-keys-transition.ts";
import { beforeInstalledWrapperProps } from "../../tools/support/compat/content-mapper/installed-wrapper-props-transition.ts";
import { beforeVNodeFunctionPropsContext } from "../../tools/support/compat/content-mapper/vnode-function-props-context-transition.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (file: string) =>
  readFileSync(new URL(file, new URL("../../", import.meta.url)), "utf8");
const oldSdk = read("tests/_fixtures/tooling/vnode-function-props/before/virtual-ts.d.ts.txt");
const entries = ["ts", "mts", "cts"].map((suffix) => `npm/cli/virtual-ts.d.${suffix}`);
const original = () => new Map(entries.map((file) => [file, oldSdk]));
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

function alias(text: string, name: string) {
  const source = ts.createSourceFile("sdk.d.ts", text, ts.ScriptTarget.Latest, true);
  const nodes = source.statements.filter(
    (node): node is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(node) && node.name.text === name,
  );
  assert.equal(nodes.length, 1, name);
  return { source, node: nodes[0]!, text: nodes[0]!.getText(source) };
}

test("all three SDK entries add only callable props and invert to the complete old image", async () => {
  const generated = await vnodeFunctionPropsExports(root, original());
  assert.deepEqual([...generated.keys()], entries);
  const oldChecker = alias(oldSdk, "$PropChecker").text;
  for (const [file, text] of generated) {
    const current = alias(text, "$PropChecker");
    assert.equal(
      current.text,
      oldChecker.replace("$IsLibraryGenericExport<C>", "$UsesCallableProps<C>"),
      `${file} retains the complete private $LiteralKeys policy`,
    );
    assert.equal(
      alias(text, "$IsLibraryGenericExport").text,
      alias(oldSdk, "$IsLibraryGenericExport").text,
      `${file} retains its original library/context predicate`,
    );
    let withoutAdded = text;
    for (const name of ["$UsesCallableProps", "$CallablePropsResolver", "$PropsResolverFor"]) {
      const added = alias(text, name);
      assert.equal(withoutAdded.split("\n" + added.text).length, 2, name);
      withoutAdded = withoutAdded.replace("\n" + added.text, "");
    }
    const restored = withoutAdded.replace(current.text, oldChecker);
    assert.equal(restored, oldSdk, `${file} full inverse, including every unrelated declaration`);
  }
  assert.equal(new Set([...generated.values()].map(sha)).size, 1);
  assert.deepEqual(
    await vnodeFunctionPropsExports(root, generated),
    generated,
    "idempotent generation",
  );
});

test("every SDK entry refuses unknown complete checker drift", async () => {
  for (const file of entries) {
    const pending = original();
    pending.set(
      file,
      oldSdk.replace("? [$LiteralKeys<T>] extends [never]", "? [never] extends [never]"),
    );
    await assert.rejects(
      vnodeFunctionPropsExports(root, pending),
      /unknown complete checker drift/u,
    );
  }
});

test("a public library/context predicate cannot be widened by this family", async () => {
  const pending = original();
  pending.set(
    entries[0]!,
    oldSdk.replace('"__ctx" extends keyof __R', '"other" extends keyof __R'),
  );
  await assert.rejects(vnodeFunctionPropsExports(root, pending), /library\/context predicate/u);
});

test("unknown or duplicate callable-props and context aliases cannot be accepted", async () => {
  const generated = await vnodeFunctionPropsExports(root, original());
  const file = entries[0]!;
  const current = generated.get(file)!;
  for (const name of ["$UsesCallableProps", "$CallablePropsResolver", "$PropsResolverFor"]) {
    const owned = alias(current, name).text;
    const wrong = new Map(generated);
    wrong.set(file, current.replace(owned, `export type ${name} = true;`));
    await assert.rejects(vnodeFunctionPropsExports(root, wrong), /callable props/u);
    const duplicate = new Map(generated);
    duplicate.set(file, current + "\n" + owned + "\n");
    await assert.rejects(vnodeFunctionPropsExports(root, duplicate), /unique /u);
  }
});

test("the complete SDK ABI changes only the native props imports and three declaration images", async () => {
  const generated = await vnodeFunctionPropsExports(root, original());
  const [file, text] = contentMapperHelperAbi(root, generated);
  assert.equal(file, "crates/vize/src/commands/content_mapper/helper-abi.json");
  const expected = asRecord(
    parseJson(read("tests/_fixtures/tooling/vnode-function-props/before/helper-abi.json.txt")),
  );
  expected.consumers = asArray(expected.consumers)
    .map((value) => {
      const name = asString(value);
      return name === "$IsLibraryGenericExport"
        ? "$UsesCallableProps"
        : name === "$PropsResolver"
          ? "$PropsResolverFor"
          : name;
    })
    .concat("$CallablePropsResolver")
    .sort();
  const hashes = new Map(
    [...generated].map(([entry, contents]) => [entry.replace("npm/cli/", ""), sha(contents)]),
  );
  for (const module of asArray(expected.modules)) {
    for (const value of asArray(asRecord(module).files)) {
      const declaration = asRecord(value);
      const hash = hashes.get(asString(declaration.path));
      if (hash) declaration.sha256 = hash;
    }
  }
  assert.deepEqual(
    parseJson(text),
    expected,
    "all modules, export conditions and private edges stay exact",
  );
});

const transition = asRecord(
  parseJson(read("tests/_fixtures/tooling/vnode-function-props/source-transition.json")),
);
const identity = (text: string) => ({ bytes: Buffer.byteLength(text), sha256: sha(text) });

test("all six current source images invert exactly and unknown images stay unrecognized", () => {
  for (const value of asArray(transition.files)) {
    const entry = asRecord(value),
      file = asString(entry.path);
    const current = beforeVNodeFunctionPropsContext(file, read(file)),
      previous = read(asString(entry.beforeImage));
    assert.deepEqual(identity(current), entry.after, file);
    assert.deepEqual(identity(previous), entry.before, file);
    assert.equal(beforeVNodeFunctionProps(file, current), previous, file);
    assert.equal(beforeVNodeFunctionProps(file, previous), previous, "idempotent predecessor");
    const unknown = current + "\n// unrecorded source\n";
    assert.equal(beforeVNodeFunctionProps(file, unknown), unknown, "no partial or global matching");
  }
});

test("both complete source-composed preambles retain the frozen listener predecessor", () => {
  const listener = asRecord(
    parseJson(read("tests/_fixtures/tooling/component-listener-keys.json")),
  );
  for (const value of asArray(transition.compiledPreambles)) {
    const entry = asRecord(value),
      previous = read(asString(entry.beforeImage));
    assert.deepEqual(identity(previous), entry.before);
    let current = previous;
    for (const value of asArray(entry.hunks)) {
      const hunk = asRecord(value),
        before = asString(hunk.before),
        after = asString(hunk.after);
      assert.equal(current.split(before).length, 2);
      current = current.replace(before, () => after);
    }
    assert.deepEqual(identity(current), entry.after);
    assert.equal(beforeVNodeFunctionPropsIn(current), previous);
    const old = asArray(listener.compiledPreambles)
      .map((value) => asRecord(value))
      .find((row) => row.path === entry.path);
    assert.ok(old);
    assert.deepEqual(identity(beforeComponentListenerKeysIn(current)), old.before);
    assert.equal(beforeVNodeFunctionPropsIn(current + "\n"), current + "\n");
  }
});

test("the source successor leaves context and listener predicates byte-identical", () => {
  const before = read(
    "tests/_fixtures/tooling/vnode-function-props/before/component-checks.d.ts.txt",
  );
  const after = read(
    "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  );
  function declaration(text: string, name: string) {
    const source = ts.createSourceFile("checks.d.ts", text, ts.ScriptTarget.Latest, true);
    const nodes: ts.TypeAliasDeclaration[] = [];
    function visit(node: ts.Node) {
      if (ts.isTypeAliasDeclaration(node) && node.name.text === name) nodes.push(node);
      ts.forEachChild(node, visit);
    }
    visit(source);
    assert.equal(nodes.length, 1);
    return nodes[0]!.getText(source);
  }
  for (const name of [
    "$ComponentEvents",
    "$ComponentListenerKeys",
    "$IsLibraryGenericExport",
    "$PropsResolver",
    "$ResolvedContextProps",
  ])
    assert.equal(declaration(after, name), declaration(before, name), name);
});

test("the generator still reaches the unchanged installed-wrapper source admission", () => {
  const old = asRecord(
    parseJson(read("tests/_fixtures/tooling/installed-wrapper-props-14187.json")),
  );
  const file = "npm/cli/scripts/generate-content-mapper-types.ts";
  const entry = asArray(old.files)
    .map((value) => asRecord(value))
    .find((row) => row.path === file);
  assert.ok(entry);
  assert.deepEqual(identity(beforeInstalledWrapperProps(file, read(file))), entry.before);
});
