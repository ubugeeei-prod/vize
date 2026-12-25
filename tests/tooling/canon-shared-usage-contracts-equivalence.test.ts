import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  beforeSharedUsageContracts,
  forwardSharedUsageContracts,
  spelledAttrs,
  spelledContract,
} from "../_helpers/shared-usage-contracts-output-transition.ts";

// Batch modules instantiate `$NativeSlotContract` and `$ResolvedVueType`. A
// standalone module still spells both, and that spelling is the oracle here.
const declarations = fs.readFileSync(
  new URL(
    "../../typechecker/typechecker/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
    import.meta.url,
  ),
  "utf8",
);
const line = (name: string): string => {
  const found = declarations
    .split("\n")
    .map((text) => text.replace(/^export /u, ""))
    .find((text) => text.startsWith(`type ${name}<`));
  assert.ok(found, name);
  return found;
};

const components = [
  "{ readonly __vizeComponentMarker: true; new (): { $slots: { a: 1 } } }",
  "{ readonly __vizeComponentMarker: true } | { readonly other: true }",
  "{ new (): { $slots: { a: 1 } } }",
  "abstract new (value: string) => object",
  "(new () => object) | ((props: {}) => unknown)",
  "(props: {}) => unknown",
  "{ readonly name: string }",
  "string",
  "any",
  "unknown",
  "never",
];
const results = [
  "{ __ctx?: { slots: { a: 1; b?: 2 } } }",
  "{ __ctx?: { slots: { a: 1 } } } | { __ctx?: { slots: { b: 2 } } }",
  "{ __ctx?: { slots: { a: 1 } } } | undefined",
  "{ __ctx?: { slots?: { a: 1 } } }",
  "{ __ctx?: { slots: any } }",
  "{ __ctx?: { slots: unknown } }",
  "{ __ctx?: { slots: never } }",
  "{ __ctx?: { props: {} } }",
  "{ __ctx: { slots: { a: 1 } } }",
  "object",
  "void",
  "any",
  "unknown",
  "never",
];

function diagnostics(content: string): string[] {
  const fixture = fileURLToPath(import.meta.url);
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    lib: ["lib.esnext.d.ts"],
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host);
  host.readFile = (file) => (file === fixture ? content : read(file));
  return ts.getPreEmitDiagnostics(ts.createProgram([fixture], options, host)).map((diagnostic) => {
    const where = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    return `${where ? where.line + 1 : "?"} TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`;
  });
}

const prelude = [
  "export {};",
  "type Equal<A, B> = (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;",
  "type Expect<T extends true> = T;",
  line("$IsGeneratedComponent"),
  line("$NativeSlotContract"),
  line("$ResolvedVueType"),
];

test("the shared slot contract equals the spelled one for every provider and result", () => {
  const cases = components.flatMap((component, c) =>
    results.map((result, r) => {
      const name = `__vize_native_slot_check_${c * results.length + r}`;
      return [
        `declare const C${name}: ${component}; declare const ${name}: ${result};`,
        spelledContract(name, `C${name}`),
        `export type E${name} = Expect<Equal<${name}_slots, $NativeSlotContract<typeof C${name}, typeof ${name}>>>;`,
      ].join(" ");
    }),
  );
  assert.equal(cases.length, 154);
  assert.deepEqual(diagnostics([...prelude, ...cases].join("\n")), []);
});

test("a slot the native component does not declare names the same authored type", () => {
  const name = "__vize_native_slot_check_0";
  const messages = [
    spelledContract(name, "Calendar"),
    `type ${name}_slots = $NativeSlotContract<typeof Calendar, typeof ${name}>; `,
  ].map((contract) =>
    diagnostics(
      [
        ...prelude,
        "interface CalendarSlots { day: 1 }",
        "declare function Calendar(props: {}): { __ctx?: { slots: CalendarSlots } };",
        `var ${name} = Calendar({});`,
        `${contract}void (undefined as unknown as ${name}_slots['missing']);`,
      ].join("\n"),
    ),
  );
  assert.deepEqual(messages[0], [
    `${prelude.length + 4} TS2339 Property 'missing' does not exist on type 'CalendarSlots'.`,
  ]);
  assert.deepEqual(messages[1], messages[0]);
});

test("the shared Vue type probe keeps a resolved type and drops an unresolved one", () => {
  const spelled = (type: string) =>
    `({ v: ${type} } extends { v: { readonly __vizeUnresolved: true } } ? {} : ${type})`;
  const source = [
    ...prelude,
    "interface VNodeProps { key?: PropertyKey }",
    "type Union = { a: 1 } | { b: 2 };",
    ...["VNodeProps", "Union", "{}", "unknown", "any", "never"].map(
      (type, index) =>
        `export type E${index} = Expect<Equal<${spelled(type)}, $ResolvedVueType<${type}>>>;`,
    ),
    "// @ts-ignore the installed package lacks this type",
    "type Missing = import('missing-vue').Gone;",
    `export type Gone = [Expect<Equal<${spelled("Missing")}, {}>>, Expect<Equal<$ResolvedVueType<Missing>, {}>>];`,
  ];
  assert.deepEqual(diagnostics(source.join("\n")), []);
});

test("the output transition restores and forwards both shared spellings exactly", () => {
  const name = "__vize_native_slot_check_3_1";
  const usage = `void (undefined as unknown as ${name}_slots['a']);\n`;
  for (const module of ["vize:virtual-ts", "vize/virtual-ts"]) {
    const base = `import("${module}").$IsGeneratedComponent;\n${spelledAttrs}\n${spelledContract(name, "UI.Table")}${usage}`;
    const head = forwardSharedUsageContracts(base);
    assert.equal(
      head,
      `import("${module}").$IsGeneratedComponent;\ntype $PublicComponentAttrs = import("${module}").$ResolvedVueType<$VueVNodeProps> & import("${module}").$ResolvedVueType<$VueAllowedComponentProps> & import("${module}").$ResolvedVueType<$VueComponentCustomProps>;\ntype ${name}_slots = import("${module}").$NativeSlotContract<typeof UI.Table, typeof ${name}>; ${usage}`,
    );
    assert.equal(beforeSharedUsageContracts(head), base);
  }
  const standalone = `${spelledAttrs}\n${spelledContract(name, "Table")}${usage}`;
  assert.equal(forwardSharedUsageContracts(standalone), standalone);
});
