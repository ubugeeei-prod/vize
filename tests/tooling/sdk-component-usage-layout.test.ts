import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "typescript";
import { componentUsageExports } from "../../npm/cli/scripts/component-usage-exports.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const canonicalPath =
  "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt";
const canonical = fs.readFileSync(path.join(root, canonicalPath), "utf8");
const privateNames = [
  "$PublicInstanceProps",
  "$ComponentPublicOverloads",
  "$FinitePropKeys",
  "$StaticRawKeys",
  "$ComponentSourcePropKeys",
  "$SetupPropKeys",
  "$AdditionalComponentProps",
  "$ExpandedComponentUsageProps",
];
const source = ts.createSourceFile(canonicalPath, canonical, ts.ScriptTarget.Latest, true);
const aliases: ts.TypeAliasDeclaration[] = [];
function visit(node: ts.Node) {
  if (
    ts.isTypeAliasDeclaration(node) &&
    [...privateNames, "$ComponentUsageProps"].includes(node.name.text)
  )
    aliases.push(node);
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(aliases.length, 9);

const shapes = [
  "any",
  "never",
  "unknown",
  "null",
  "string",
  "{}",
  "new () => { $props: { raw: string } }",
  "abstract new () => { $props: { raw: string } }",
  "(props: { raw: number }) => unknown",
  "{ readonly __vizeComponentMarker: true; readonly __vizeRawProps?: { raw: string } }",
  "{ readonly __vizeComponentMarker: true; readonly __vizeComponentSelf?: { (): any; readonly raw: { raw: number } } }",
  "{ readonly __vizeComponentMarker: true; readonly __vizeComponentSelf?: { (): unknown; readonly raw: unknown } }",
  "{ new (): { $props: { raw: string; added: number } }; readonly __vizeComponentMarker: true; readonly __vizeRawProps?: { raw: string }; setup?: (this: void, props: { raw: string; added: number }) => unknown }",
  "{ new (): { $props: { a: string } }; new (n: number): { $props: { b: number } }; readonly __vizeComponentMarker: true; setup?: { (this: void, props: { a: string }): unknown; (this: void, props: { b: number }): unknown } }",
  "{ new (): { $props: any }; readonly __vizeComponentMarker: true; setup?: (this: void, props: any) => any }",
  "{ [key: string]: unknown; new (): { $props: { raw: string } } }",
  "(new () => { $props: { a: string } }) | ((props: { b: number }) => unknown)",
];

/** Compare the real package entry against the complete, unchanged inline default. */
export function componentUsageOracle(specifier: string, extension = "ts"): string {
  return [
    `import type * as SDK from ${JSON.stringify(specifier)};`,
    `import type { $ComponentUsageProps as OriginalUsage } from "./node_modules/vize/virtual-ts-component-props.${extension === "cts" ? "cjs" : "js"}";`,
    "type $IsAny<T> = SDK.IsAny<T>;",
    "type $ComponentRawProps<C> = SDK.$ComponentRawProps<C>;",
    "namespace Inline {",
    ...aliases.map((node) => node.getText(source)),
    "}",
    "type Equal<A,B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;",
    "type Expect<T extends true> = T;",
    "function forward<C>(p: OriginalUsage<C>): SDK.$ComponentUsageProps<C> { return p; }",
    "function backward<C>(p: SDK.$ComponentUsageProps<C>): OriginalUsage<C> { return p; }",
    "function explicitForward<C,P>(p: Inline.$ComponentUsageProps<C,P>): SDK.$ComponentUsageProps<C,P> { return p; }",
    "function explicitBackward<C,P>(p: SDK.$ComponentUsageProps<C,P>): Inline.$ComponentUsageProps<C,P> { return p; }",
    ...shapes.flatMap((shape, index) => [
      `type C${index} = ${shape};`,
      `type D${index} = Expect<Equal<Inline.$ComponentUsageProps<C${index}>, SDK.$ComponentUsageProps<C${index}>>>;`,
      ...[
        "any",
        "never",
        "unknown",
        "{ explicit: 1 }",
        "{ optional?: string }",
        "{ a: 1 } | { b: 2 }",
      ].map(
        (p, i) =>
          `type E${index}_${i} = Expect<Equal<Inline.$ComponentUsageProps<C${index}, ${p}>, SDK.$ComponentUsageProps<C${index}, ${p}>>>;`,
      ),
    ]),
    "declare const self: { new (): { $props: { raw: string } }; readonly __vizeComponentMarker: true; readonly __vizeRawProps?: { raw: string }; readonly __vizeComponentSelf?: { (): typeof self; readonly raw: { raw: string } } };",
    "type ExactSelf = Expect<Equal<SDK.$ComponentUsageProps<typeof self>, { raw: string }>>;",
    "type Extra = typeof self & { new (): { $props: { raw: string; added: number } }; setup?: (this: void, props: { raw: string; added: number }) => unknown };",
    "type ForwardIntersection = Expect<Equal<Inline.$ComponentUsageProps<Extra>, SDK.$ComponentUsageProps<Extra>>>;",
    "type ReverseIntersection = Expect<Equal<Inline.$ComponentUsageProps<{ setup?: (this: void, props: { added: number }) => unknown } & typeof self>, SDK.$ComponentUsageProps<{ setup?: (this: void, props: { added: number }) => unknown } & typeof self>>>;",
    "const accepts: SDK.$ComponentUsageProps<typeof self> = { raw: 'ok' };",
    "// @ts-expect-error the source-owned prop is still required",
    "const missing: SDK.$ComponentUsageProps<typeof self> = {};",
    "// @ts-expect-error source-owned payload types are retained",
    "const wrong: SDK.$ComponentUsageProps<typeof self> = { raw: 1 };",
  ].join("\n");
}

for (const mode of ["Node16", "NodeNext"] as const)
  for (const extension of ["mts", "cts", "ts"])
    for (const exactOptionalPropertyTypes of [false, true])
      void test(`component usage layout preserves defaults, deferred generics and explicit parameters: ${mode}/${extension}/${exactOptionalPropertyTypes}`, (t) => {
        const directory = fs.realpathSync(
          fs.mkdtempSync(path.join(os.tmpdir(), "vize-usage-layout-")),
        );
        t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
        const pkg = path.join(directory, "node_modules/vize");
        fs.mkdirSync(pkg, { recursive: true });
        const manifest = fs.readFileSync(path.join(root, "npm/cli/package.json"), "utf8");
        fs.writeFileSync(path.join(pkg, "package.json"), manifest);
        fs.writeFileSync(
          path.join(directory, "package.json"),
          '{"private":true,"type":"module"}\n',
        );
        for (const file of (JSON.parse(manifest) as { files: string[] }).files.filter((file) =>
          /\.d\.(?:ts|mts|cts)$/u.test(file),
        )) {
          fs.mkdirSync(path.dirname(path.join(pkg, file)), { recursive: true });
          fs.copyFileSync(path.join(root, "npm/cli", file), path.join(pkg, file));
        }
        fs.symlinkSync(
          fs.realpathSync(path.join(root, "npm/cli/node_modules")),
          path.join(pkg, "node_modules"),
          "dir",
        );
        const input = path.join(directory, `consumer.${extension}`);
        fs.writeFileSync(
          input,
          componentUsageOracle(
            extension === "ts" ? "./node_modules/vize/virtual-ts.js" : "vize/virtual-ts",
            extension,
          ),
        );
        const program = ts.createProgram([input], {
          strict: true,
          noEmit: false,
          skipLibCheck: false,
          exactOptionalPropertyTypes,
          verbatimModuleSyntax: true,
          target: ts.ScriptTarget.ESNext,
          module: ts.ModuleKind[mode],
          moduleResolution: ts.ModuleResolutionKind[mode],
          types: [],
        });
        assert.deepEqual(
          ts
            .getPreEmitDiagnostics(program)
            .map(
              (d) =>
                `${d.file?.fileName}:${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
            ),
          [],
        );
        const leaf = program.getSourceFile(
          path.join(
            pkg,
            extension === "cts"
              ? "virtual-ts-component-props.d.cts"
              : "virtual-ts-component-props.d.ts",
          ),
        );
        assert.ok(leaf, "physical consumer resolves the shipped leaf");
        const checker = program.getTypeChecker();
        assert.deepEqual(
          checker
            .getExportsOfModule(checker.getSymbolAtLocation(leaf)!)
            .map((symbol) => symbol.name),
          ["$ComponentUsageProps"],
        );
        const module = checker.getSymbolAtLocation(
          program.getSourceFile(input)!.statements.filter(ts.isImportDeclaration)[0]!
            .moduleSpecifier,
        )!;
        const usage = checker
          .getExportsOfModule(module)
          .find((symbol) => symbol.name === "$ComponentUsageProps")!;
        assert.equal(usage.flags & ts.SymbolFlags.Alias, ts.SymbolFlags.Alias);
        const declaration = checker.getAliasedSymbol(usage)
          .declarations![0]! as ts.TypeAliasDeclaration;
        assert.equal(
          declaration.getSourceFile(),
          leaf,
          "the public name aliases the complete original declaration",
        );
        const normalize = (node: ts.Node) => {
          const transformed = ts.transform(node, [
            (context) => {
              const visit: ts.Visitor = (n) =>
                ts.isParenthesizedTypeNode(n)
                  ? ts.visitNode(n.type, visit)
                  : ts.visitEachChild(n, visit, context);
              return (n) => ts.visitNode(n, visit) as ts.Node;
            },
          ]);
          try {
            return ts
              .createPrinter({ removeComments: true })
              .printNode(ts.EmitHint.Unspecified, transformed.transformed[0]!, node.getSourceFile())
              .replace(/^export\s+/u, "")
              .replace(/\s+/gu, "");
          } finally {
            transformed.dispose();
          }
        };
        assert.equal(
          normalize(declaration),
          normalize(aliases.at(-1)!),
          "full body and generic defaults remain source-owned",
        );
        assert.equal(
          checker.getAliasedSymbol(usage).flags & ts.SymbolFlags.Value,
          0,
          "there is no runtime public export",
        );
        const emitted: string[] = [];
        const result = program.emit(undefined, (file, text) => {
          assert.equal(path.dirname(file), directory, "declarations produce no runtime SDK files");
          assert.ok(!text.includes("virtual-ts"), "type consumers do not import a runtime helper");
          emitted.push(file);
        });
        assert.equal(result.emitSkipped, false);
        assert.equal(emitted.length, 1, "only the authored consumer has JavaScript output");
        const exports = checker.getExportsOfModule(module).map((symbol) => symbol.name);
        for (const name of privateNames) assert.ok(!exports.includes(name), name);
      });

void test("component usage generator is idempotent and refuses source or public contract drift", async () => {
  const current = await componentUsageExports(root, new Map());
  assert.equal(current.size, 5);
  for (const [file, text] of current)
    assert.equal(text, fs.readFileSync(path.join(root, file), "utf8"));
  for (const [file, before, after] of [
    [canonicalPath, "__P = NoInfer<C>", "__Q = NoInfer<C>"],
    [canonicalPath, "type $AdditionalComponentProps", "type $UnknownAdditionalComponentProps"],
    [
      "npm/cli/virtual-ts-component-props.d.ts",
      "Record<string, unknown> : __P",
      "Record<string, never> : __P",
    ],
    [
      "npm/cli/virtual-ts.d.mts",
      "export import $ComponentUsageProps = __vizeUsage.$ComponentUsageProps;",
      "export import $ComponentUsageProps = __vizeUsage.$UnknownUsageProps;",
    ],
    [
      "npm/cli/virtual-ts-component-props.d.ts",
      "type $FinitePropKeys",
      "type $UnknownFinitePropKeys",
    ],
    [
      "npm/cli/virtual-ts-component-props.d.cts",
      "Record<string, unknown> : __P",
      "Record<string, never> : __P",
    ],
  ]) {
    const text = fs.readFileSync(path.join(root, file!), "utf8");
    assert.ok(text.includes(before!), before);
    await assert.rejects(
      componentUsageExports(root, new Map([[file!, text.replace(before!, after!)]])),
      file,
    );
  }
});
