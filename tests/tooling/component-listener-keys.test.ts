import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import ts from "../../cli/npm/vize/node_modules/typescript/lib/typescript.js";

import {
  beforeComponentListenerKeys,
  beforeComponentListenerKeysIn,
} from "../../.x/support/compat/content-mapper/component-listener-keys-transition.ts";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";

const read = (path: string) => readFileSync(recordedSource(path), "utf8");
const record = JSON.parse(read("tests/_fixtures/tooling/component-listener-keys.json")) as {
  files: { path: string; before: { sha256: string } }[];
};
const declarations = "crates/vize_canon/src/virtual_ts/helpers/declarations/";
const entries = [
  "cli/npm/vize/virtual-ts.d.ts",
  "cli/npm/vize/virtual-ts.d.mts",
  "cli/npm/vize/virtual-ts.d.cts",
];

test("every SDK entry and the batch preamble export the same $ComponentListenerKeys map", () => {
  const canonical = read(`${declarations}component-checks.d.ts.txt`);
  assert.equal(canonical.split("export type $ComponentListenerKeys<C> =").length, 2);
  for (const entry of entries) {
    assert.equal(read(entry).split("export type $ComponentListenerKeys<C> =").length, 2, entry);
  }
});

test("the recorded transition removes exactly the added map from every recorded source", () => {
  for (const file of record.files) {
    const current = read(file.path);
    const previous = beforeComponentListenerKeys(file.path, current);
    assert.notEqual(previous, current, file.path);
    assert.equal(previous.includes("ComponentListenerKey"), false, file.path);
    assert.equal(beforeComponentListenerKeys(file.path, previous), previous);
  }
  assert.equal(beforeComponentListenerKeysIn("unrelated"), "unrelated");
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

// The previous per-usage witness, spelled over the full event map.
const previousWitness =
  "type Previous<C> = { [K in keyof $ComponentEvents<C> & string as `on${Capitalize<$ComponentAttrCamel<K>>}`]?: unknown };";
const helpers = () => {
  const checks = read(`${declarations}component-checks.d.ts.txt`);
  return [
    read(`${declarations}shared-prop-keys.d.ts.txt`).split("\n")[0]!,
    declaration(read(`${declarations}component-global-attributes.d.ts.txt`), "$ComponentAttrCamel"),
    declaration(checks, "$EventName"),
    declaration(checks, "$KebabEventAliases"),
    declaration(checks, "$ComponentEvents"),
    previousWitness,
    declaration(checks, "$ComponentListenerKeys").replace("$ComponentListenerKeys<", "Canonical<"),
    declaration(read("cli/npm/vize/virtual-ts-globals.d.ts"), "$ComponentListenerKeyMap"),
    declaration(read(entries[0]!), "$ComponentListenerKeys").replace(
      "$ComponentListenerKeys<",
      "Sdk<",
    ),
  ];
};
// Raw emits, an event map, class `$props`, function and generic function
// props, and an empty surface; names cover kebab, camel, uppercase runs,
// digits, a trailing dash, `update:` forms and a bare `on` prop.
const components = [
  "declare const UnionRaw: { __vizeRawEmits?: { shared: []; left: [] }; __vizeEventMap?: {} } | { __vizeRawEmits?: { shared: []; right: [] }; __vizeEventMap?: {} };",
  "declare const UnionEventMap: { __vizeRawEmits?: {}; __vizeEventMap?: { shared: []; left: [] } } | { __vizeRawEmits?: {}; __vizeEventMap?: { shared: []; right: [] } };",
  "declare const UnionInstance: { new (): { $props: { onShared?: () => void; onLeft?: () => void } } } | { new (): { $props: { onShared?: () => void; onRight?: () => void } } };",
  "declare const UnionFunctional: ((props: { onShared?: () => void; onLeft?: () => void }) => any) | ((props: { onShared?: () => void; onRight?: () => void }) => any);",
  "declare const UnionMixed: { __vizeRawEmits?: { shared: []; left: [] }; __vizeEventMap?: {} } | { new (): { $props: { onShared?: () => void; onRight?: () => void } } };",
  "declare const UnionCamelCollision: { __vizeRawEmits?: { shared: []; fooBar: [] }; __vizeEventMap?: {} } | { __vizeRawEmits?: { shared: []; FooBar: [] }; __vizeEventMap?: {} };",
  'declare const UnionKebabAlias: { __vizeRawEmits?: { shared: []; fooBar: [] }; __vizeEventMap?: {} } | { __vizeRawEmits?: { shared: []; "foo-bar": [] }; __vizeEventMap?: {} };',
  "declare const Any: any; declare const Unknown: unknown; declare const Never: never;",
  'declare const Raw: { __vizeRawEmits?: { "row-click": [n: number]; "update:query": [v: string]; fooBar: []; FooBaz: []; "x-y-z": []; "trail-": []; "update:model-value": []; fooBAR: []; ab1C: [] }; __vizeEventMap?: {} };',
  'declare const EventMap: { __vizeRawEmits?: {}; __vizeEventMap?: { close: []; "open-change": []; "update:modelValue": []; Big: [] } };',
  'declare const Instance: { new (...args: any[]): { $props: { title?: string; onRowClick?: () => void; "onUpdate:query"?: () => void; "onOpen-change"?: () => void; onclick?: () => void; onVnodeMounted?: () => void; on?: () => void; onFooBAR?: () => void; "on-dash"?: () => void } } };',
  'declare const Functional: (props: { onAlpha?: () => void; onBetaGamma?: () => void; "onUpdate:modelValue"?: () => void; value?: number }) => any;',
  'declare const Generic: <T>(props: { items: T[]; onSelect?: (t: T) => void; "onUpdate:items"?: (t: T[]) => void }) => any;',
  "declare const Empty: { new (...args: any[]): { $props: { title?: string } } };",
];
const names = [
  "UnionRaw",
  "UnionEventMap",
  "UnionInstance",
  "UnionFunctional",
  "UnionMixed",
  "UnionCamelCollision",
  "UnionKebabAlias",
  "Any",
  "Unknown",
  "Never",
  "Raw",
  "EventMap",
  "Instance",
  "Functional",
  "Generic",
  "Empty",
];

test("the batch and SDK maps produce exactly the previous listener keys", () => {
  assert.equal(
    new Set(entries.map((entry) => declaration(read(entry), "$ComponentListenerKeys"))).size,
    1,
  );
  const probe = [
    ...helpers(),
    ...components,
    "type Same<A, B> = (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;",
    ...names.map(
      (name) =>
        `const same${name}: [Same<Previous<typeof ${name}>, Canonical<typeof ${name}>>, Same<Previous<typeof ${name}>, Sdk<typeof ${name}>>] = [true, true];`,
    ),
    `export { ${names.map((name) => `same${name}`).join(", ")} };`,
  ].join("\n");
  assert.deepEqual(check(probe), [], probe);
});

/**
 * A message with the printed object's members in name order. TypeScript 7
 * hosts (tsgo, tsrs), which run the generated check, print them in that
 * order; this JavaScript checker prints them in key-creation order.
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
const checkInNameOrder = (probe: string) => check(probe).map(membersInNameOrder);

test("an unknown listener reports the same message through either map", () => {
  const literals: Record<string, string> = {
    UnionRaw: "{ onShared: undefined as never, onLeft: undefined as never }",
    UnionEventMap: "{ onShared: undefined as never, onRight: undefined as never }",
    UnionInstance: "{ onShared: undefined as never, onLeft: undefined as never }",
    UnionFunctional: "{ onShared: undefined as never, onRight: undefined as never }",
    UnionMixed: "{ onShared: undefined as never, onLeft: undefined as never }",
    UnionCamelCollision: "{ onShared: undefined as never, onFooBar: undefined as never }",
    Raw: '{ onRowClick: undefined as never, onNope: undefined as never, "onUpdate:query": undefined as never }',
    EventMap: "{ onClose: undefined as never, onMissing: undefined as never }",
    Instance: "{ onRowClick: undefined as never, onUnknownThing: undefined as never }",
    Functional: "{ onAlpha: undefined as never, onZeta: undefined as never }",
    Generic: "{ onSelect: undefined as never, onOther: undefined as never }",
  };
  // The generated check reads the witness through `infer`, so the message
  // prints its members rather than an alias name.
  const usages = (witness: (component: string) => string) =>
    Object.entries(literals).map(
      ([name, literal]) =>
        `export const ${name.toLowerCase()}: (${witness(`typeof ${name}`)}) extends infer __Events ? keyof __Events extends never ? unknown : __Events : never = ${literal};`,
    );
  // The previous check spelled the mapped type inline at each usage.
  const previous = checkInNameOrder(
    [
      ...helpers(),
      ...components,
      ...usages(
        (component) =>
          `{ [K in keyof $ComponentEvents<${component}> & string as \`on\${Capitalize<$ComponentAttrCamel<K>>}\`]?: unknown }`,
      ),
    ].join("\n"),
  );
  assert.equal(previous.length, Object.keys(literals).length);
  assert.deepEqual(
    checkInNameOrder(
      [...helpers(), ...components, ...usages((component) => `Canonical<${component}>`)].join("\n"),
    ),
    previous,
  );
  assert.deepEqual(
    checkInNameOrder(
      [...helpers(), ...components, ...usages((component) => `Sdk<${component}>`)].join("\n"),
    ),
    previous,
  );
});
