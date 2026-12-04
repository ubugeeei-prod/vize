import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import ts from "../../npm/cli/node_modules/typescript/lib/typescript.js";
import {
  callablePropsLayout,
  callablePropsLeaf,
  callablePropsLeafExports,
  callablePropsNames,
} from "../../npm/cli/scripts/vnode-function-props-leaf.ts";
import { contentMapperHelperAbi } from "../../npm/cli/scripts/content-mapper-helper-abi.ts";
import { beforeVNodeFunctionPropsLeaf } from "../../tools/support/compat/content-mapper/vnode-function-props-leaf-transition.ts";
import { beforeVNodeFunctionPropsContext } from "../../tools/support/compat/content-mapper/vnode-function-props-context-transition.ts";
import { beforeVNodeFunctionProps } from "../../tools/support/compat/content-mapper/vnode-function-props-transition.ts";
import { beforeNativeContentMapperLaunch } from "../../tools/support/compat/content-mapper/native-content-mapper-launch-transition.ts";
import { asArray, asRecord, asString, parseJson } from "../../tools/support/json-value.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const identity = (text: string) => ({ bytes: Buffer.byteLength(text), sha256: sha(text) });
const prefix = "tests/_fixtures/tooling/vnode-function-props-leaf";
const inline = read(`${prefix}/before/virtual-ts.d.ts.txt`);
const entries = ["ts", "mts", "cts"].map((suffix) => `npm/cli/virtual-ts.d.${suffix}`);
const layout = callablePropsLayout(inline);
const record = asRecord(parseJson(read(`${prefix}/source-transition.json`)));
function alias(text: string, name: string) {
  const source = ts.createSourceFile("sdk.d.ts", text, ts.ScriptTarget.Latest, true);
  const nodes = source.statements.filter(
    (node): node is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(node) && node.name.text === name,
  );
  if (nodes.length) {
    assert.equal(nodes.length, 1, name);
    return nodes[0]!.getText(source);
  }
  const imports = source.statements.filter(
    (node): node is ts.ImportDeclaration =>
      ts.isImportDeclaration(node) &&
      !!node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings) &&
      node.importClause.namedBindings.elements.some((element) => element.name.text === name),
  );
  assert.equal(imports.length, 1, `one private ${name} import`);
  return imports[0]!.getText(source);
}

test("six exact independent aliases move into one import-free private leaf below source limits", () => {
  assert.equal(sha(inline), "10a7d9d95abf1dfa5be30f2e27b330f5295991dc61c439dcd673fd6f7efd31f0");
  for (const name of callablePropsNames)
    assert.equal(alias(layout.leaf, name), alias(inline, name));
  assert.deepEqual(ts.preProcessFile(layout.leaf).importedFiles, []);
  const leaf = ts.createSourceFile("leaf.d.ts", layout.leaf, ts.ScriptTarget.Latest, true);
  assert.deepEqual(
    leaf.statements.map((node) => ts.isTypeAliasDeclaration(node) && node.name.text),
    callablePropsNames,
  );
  for (const file of entries) {
    assert.equal(read(file), layout.forwarded);
    assert.equal(alias(read(file), "$PropChecker"), alias(inline, "$PropChecker"));
    assert.equal(
      read(file)
        .split("\n")
        .find((line) => line.includes("[$LiteralKeys<T>]")),
      inline.split("\n").find((line) => line.includes("[$LiteralKeys<T>]")),
      "the private LiteralKeys branch remains exact inside the complete checker",
    );
    assert.ok(read(file).trimEnd().split("\n").length <= 500);
  }
  assert.equal(read(callablePropsLeaf), layout.leaf);
  assert.ok(layout.leaf.trimEnd().split("\n").length <= 500);
});

test("generation is complete and idempotent while private or forwarded drift refuses", async () => {
  const original = new Map(entries.map((file) => [file, inline]));
  const generated = await callablePropsLeafExports(root, original);
  assert.deepEqual([...generated.keys()], [...entries, callablePropsLeaf]);
  assert.deepEqual(await callablePropsLeafExports(root, generated), generated);
  assert.deepEqual(await callablePropsLeafExports(root, new Map()), generated);
  for (const file of entries) {
    const wrong = new Map(generated);
    wrong.set(file, generated.get(file)! + "\n// unreviewed\n");
    await assert.rejects(
      callablePropsLeafExports(root, wrong),
      /unknown complete forwarded layout/u,
    );
  }
  for (const text of [layout.leaf + "\n", layout.leaf.replace("infer __R", "infer __Other")]) {
    const wrong = new Map(generated);
    wrong.set(callablePropsLeaf, text);
    await assert.rejects(callablePropsLeafExports(root, wrong), /unknown private/u);
  }
  const checker = new Map(original);
  checker.set(
    entries[0]!,
    inline.replace("? [$LiteralKeys<T>] extends [never]", "? [never] extends [never]"),
  );
  await assert.rejects(callablePropsLeafExports(root, checker), /unknown complete checker drift/u);
});

test("every full source inverse precedes unchanged callback-context and original records", () => {
  for (const value of asArray(record.files)) {
    const row = asRecord(value),
      file = asString(row.path),
      current = read(file),
      previous = read(asString(row.beforeImage));
    assert.deepEqual(identity(current), row.after);
    assert.deepEqual(identity(previous), row.before);
    assert.equal(beforeVNodeFunctionPropsLeaf(file, current), previous);
    assert.equal(beforeVNodeFunctionPropsLeaf(file, previous), previous);
    const first = asRecord(asArray(row.hunks)[0]),
      hunk = asString(first.after);
    for (const unknown of [
      current + "\n",
      current.replace(hunk, ""),
      current.replace(hunk, hunk + hunk),
    ])
      assert.equal(beforeVNodeFunctionPropsLeaf(file, unknown), unknown);
    assert.equal(beforeVNodeFunctionPropsLeaf(`foreign/${file}`, current), current);
  }
  for (const value of asArray(record.additions)) {
    const row = asRecord(value),
      file = asString(row.path);
    assert.equal(row.before, null);
    assert.deepEqual(identity(read(file)), row.after);
    assert.equal(beforeVNodeFunctionPropsLeaf(file, read(file)), "", "absence transport only");
    assert.equal(beforeVNodeFunctionPropsLeaf(file, read(file) + "\n"), read(file) + "\n");
  }
  const initial = read(
    "tests/_fixtures/tooling/vnode-function-props-context/before/virtual-ts.d.ts.txt",
  );
  const original = read("tests/_fixtures/tooling/vnode-function-props/before/virtual-ts.d.ts.txt");
  for (const file of entries) {
    assert.equal(beforeVNodeFunctionPropsContext(file, read(file)), initial);
    assert.equal(beforeVNodeFunctionProps(file, read(file)), original);
  }
});

test("manifest and full strict ABI add only the private leaf and affected declaration identities", () => {
  const manifest = asRecord(parseJson(read("npm/cli/package.json")));
  const before = asRecord(parseJson(read(`${prefix}/before/package.json.txt`)));
  assert.deepEqual(
    asArray(manifest.files).filter((value) => value !== "virtual-ts-props.d.ts"),
    before.files,
  );
  assert.equal(
    asArray(manifest.files).filter((value) => value === "virtual-ts-props.d.ts").length,
    1,
  );
  assert.deepEqual({ ...manifest, files: before.files }, before);
  const native = asRecord(
    parseJson(read("tests/_fixtures/tooling/native-content-mapper-launch-manifest.json")),
  );
  const nativeManifest = asArray(native.files)
    .map((value) => asRecord(value))
    .find((value) => value.path === "npm/cli/package.json");
  assert.ok(nativeManifest);
  assert.deepEqual(
    identity(beforeNativeContentMapperLaunch("npm/cli/package.json", read("npm/cli/package.json"))),
    nativeManifest.before,
    "the original native-launch manifest custody remains exact",
  );
  const [file, generated] = contentMapperHelperAbi(root, new Map());
  assert.equal(generated, read(file), "official generator checks every private declaration");
  const actual = asRecord(parseJson(generated));
  const expected = asRecord(parseJson(read(`${prefix}/before/helper-abi.json.txt`)));
  for (const value of asArray(expected.modules)) {
    const module = asRecord(value),
      files = asArray(module.files).map((value) => asRecord(value));
    if (!files.some((row) => asString(row.path).startsWith("virtual-ts.d."))) continue;
    for (const row of files)
      if (asString(row.path).startsWith("virtual-ts.d.")) row.sha256 = sha(layout.forwarded);
    files.push({ path: "virtual-ts-props.d.ts", sha256: sha(layout.leaf) });
    module.files = files.sort((left, right) =>
      asString(left.path) < asString(right.path)
        ? -1
        : asString(left.path) > asString(right.path)
          ? 1
          : 0,
    );
  }
  assert.deepEqual(
    actual,
    expected,
    "consumer names, export conditions and all other private edges exact",
  );
  for (const value of asArray(record.historicalRecords)) {
    const row = asRecord(value);
    assert.deepEqual(identity(read(asString(row.path))), { bytes: row.bytes, sha256: row.sha256 });
  }
  for (const value of asArray(record.unchangedPreambleClosure)) {
    const row = asRecord(value);
    assert.deepEqual(identity(read(asString(row.path))), { bytes: row.bytes, sha256: row.sha256 });
  }
});

test("identical public forwarders cannot authenticate a missing or stale private leaf", async () => {
  const temporary = mkdtempSync(path.join(os.tmpdir(), "vize-leaf-inverse-"));
  try {
    const files = [
      "tools/support/compat/content-mapper/vnode-function-props-leaf-transition.ts",
      "tools/support/compat/content-mapper/vnode-resolver-diagnostic-position-transition.ts",
      "tools/support/json-value.ts",
      `${prefix}/source-transition.json`,
      "tests/_fixtures/tooling/vnode-resolver-diagnostic-position/source-transition.json",
    ];
    for (const file of files) {
      mkdirSync(path.dirname(path.join(temporary, file)), { recursive: true });
      writeFileSync(path.join(temporary, file), read(file));
    }
    writeFileSync(path.join(temporary, "package.json"), '{"type":"module"}\n');
    const loaded: unknown = await import(pathToFileURL(path.join(temporary, files[0]!)).href);
    const restore = asRecord(loaded).beforeVNodeFunctionPropsLeaf;
    assert.equal(typeof restore, "function");
    assert.ok(typeof restore === "function");
    assert.throws(() => restore(entries[0], layout.forwarded), "missing leaf must refuse");
    const leaf = path.join(temporary, callablePropsLeaf);
    mkdirSync(path.dirname(leaf), { recursive: true });
    writeFileSync(leaf, layout.leaf.replace("__vizeResolveProps?: unknown", "other?: unknown"));
    assert.throws(() => restore(entries[0], layout.forwarded), /complete current private/u);
    writeFileSync(leaf, layout.leaf);
    assert.equal(restore(entries[0], layout.forwarded), inline);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
