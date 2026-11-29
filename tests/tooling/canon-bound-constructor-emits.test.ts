import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "typescript";
import { beforeGenericConstructorBoundEmits } from "../../tools/support/compat/content-mapper/generic-constructor-bound-emits-transition.ts";
import { beforeGenericConstructorBoundInstance } from "../../tools/support/compat/content-mapper/generic-constructor-bound-instance-transition.ts";
import { beforeBoundConstructorContext } from "../../tools/support/compat/content-mapper/bound-constructor-context-transition.ts";

const repo = new URL("../../", import.meta.url);
const read = (path: string) => fs.readFileSync(new URL(path, repo), "utf8");
const boundPath =
  "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance.rs";
const inferencePath =
  "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs";
const record = JSON.parse(read("tests/_fixtures/tooling/generic-constructor-bound-emits.json"));
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

void test("bound emit source custody restores only the two exact predecessor images", () => {
  for (const file of record.files) {
    const current = beforeBoundConstructorContext(file.path, read(file.path));
    assert.equal(Buffer.byteLength(current), file.after.bytes);
    assert.equal(hash(current), file.after.sha256);
    const previous = beforeGenericConstructorBoundEmits(file.path, current);
    assert.equal(Buffer.byteLength(previous), file.before.bytes);
    assert.equal(hash(previous), file.before.sha256);
    assert.equal(beforeGenericConstructorBoundEmits(file.path, previous), previous);
    for (const mutated of [
      current + current,
      current.replace(file.hunks[0].after, ""),
      current + "\n",
    ]) {
      assert.equal(beforeGenericConstructorBoundEmits(file.path, mutated), mutated);
    }
  }
  const old = JSON.parse(read("tests/_fixtures/tooling/generic-constructor-bound-instance.json"))
    .files[0];
  assert.equal(
    hash(beforeGenericConstructorBoundInstance(inferencePath, read(inferencePath))),
    old.before.sha256,
  );
});

// Preserve the authenticated historical frame oracle, including raw/camel
// listener lookup. The current constructor witness is qualified separately by
// bound-constructor-factory-inference.test.ts and its 22 actual-source shapes.
const historicalBoundSource = beforeBoundConstructorContext(boundPath, read(boundPath));
const strings = (source: string) =>
  [...source.matchAll(/cstr!\(\s*("(?:[^"\\]|\\.)*")/gu)].map((match) => JSON.parse(match[1]!));
const format = (source: string, values: Record<string, string | number>) =>
  source
    .replaceAll("{{", "\u0001")
    .replaceAll("}}", "\u0002")
    .replace(/\{(\w+)\}/gu, (_, key: string) => {
      assert.ok(key in values, key);
      return String(values[key]);
    })
    .replaceAll("\u0001", "{")
    .replaceAll("\u0002", "}");
const listenerSource = read(
  "crates/vize_canon/src/virtual_ts/scope/component_events/listener_contract.rs",
)
  .split("pub(super) fn listener_args(")[1]!
  .split("\n}\n")[0]!;
const listenerStrings = strings(listenerSource);
assert.equal(listenerStrings.length, 2);
const listenerArgs = (props: string, raw_key: string) => {
  const values = { props, prop_key: "onFooBar", raw_key };
  const missing = raw_key === "never" ? "unknown[]" : format(listenerStrings[0]!, values);
  return format(listenerStrings[1]!, { ...values, missing });
};
const frame = (source: string, i: number, raw: string, hoisted: boolean) => {
  const body = source.split("pub(super) fn args_frame(")[1]!;
  const parts = strings(body);
  const props = format(parts[0]!, { usage_idx: i });
  const args = listenerArgs(props, raw);
  const close = body.match(/\n\s*"(\) : [^"]*)",/u)?.[1];
  assert.ok(close);
  if (parts.length === 2) return format(parts[1]!, { args }) + "[unknown]" + close;
  assert.equal(parts.length, 3);
  const selector = hoisted ? 'import("vize:virtual-ts").__EmitProps' : "__EmitProps";
  const emits = format(parts[1]!, { emit_props: selector, usage_idx: i });
  return format(parts[2]!, { args, emit_args: listenerArgs(emits, raw) }) + "[unknown]" + close;
};
const declarations = "crates/vize_canon/src/virtual_ts/helpers/declarations/";
const helpers =
  ["core-types.d.ts.txt", "emit-overloads.d.ts.txt", "emit-props.d.ts.txt"]
    .map((name) => read(declarations + name))
    .join("\n") +
  '\ndeclare module "vize:virtual-ts" { export type __EmitProps<T> = $ResolvedEmitProps<T>; }\n';
const shapes = [
  ["{$props:{value:string};$emit:(event:'fooBar',value:string)=>void}", "[string]"],
  ["{$props:{value:number};$emit:(event:'fooBar',value:number)=>void}", "[number]"],
  [
    "{$props:{onFooBar?:(value:boolean)=>void};$emit:(event:'fooBar',value:string)=>void}",
    "[boolean]",
  ],
  ["{$props:{};$emit:(event:'fooBar',value:Date)=>void}", "[Date]"],
  ["{$props:{onFooBar?:()=>void};$emit:(event:'fooBar',value:string)=>void}", "[]"],
  ["{$props:{};$emit:(event:'fooBar')=>void}", "[]"],
  ["{$props:{};$emit:unknown}", "[unknown]"],
  ["{$props:{};$emit:any}", "[unknown]"],
  ["{$props:{}}", "[unknown]"],
  ["{$props:{};$emit:never}", "[unknown]"],
  ["{$props:{};$emit:(event:string,...args:any[])=>void}", "[unknown]"],
  [
    "{$props:{onFooBar?:(value:unknown)=>void};$emit:(event:'fooBar',value:string)=>void}",
    "[unknown]",
  ],
  ["{$props:{onFooBar?:(value:any)=>void};$emit:(event:'fooBar',value:string)=>void}", "[any]"],
  ["{$props:{};$emit:(event:'fooBar',value:string,count:number)=>void}", "[string,number]"],
  [
    "{$props:{};$emit:{(event:'fooBar',value:string):void;(event:'close',value:number):void}}",
    "[string]",
  ],
  ["{$props:{};$emit:(event:'foo-bar',value:string)=>void}", "[string]"],
];
for (const hoisted of [false, true]) {
  for (const exactOptionalPropertyTypes of [false, true]) {
    void test(`historical bound emits preserve payloads and known props (hoisted: ${hoisted}, exact optional: ${exactOptionalPropertyTypes})`, () => {
      const body = [
        "export {};",
        "type Equal<A,B>=(<T>()=>T extends A?1:2) extends (<T>()=>T extends B?1:2)?true:false; type Expect<T extends true>=T;",
        ...(hoisted ? ["type __EmitProps<T>={onFooBar:(value:RegExp)=>void};"] : []),
        ...shapes.flatMap(([instance, expected], i) => [
          `declare const __vize_emit_instance_${i}:${instance};`,
          `type Result${i}=${frame(historicalBoundSource, i, i === 15 ? "'onFoo-bar'" : "never", hoisted)};`,
          `type Check${i}=Expect<Equal<Result${i},${expected}>>;`,
        ]),
        `type Before=${frame(beforeGenericConstructorBoundEmits(boundPath, read(boundPath)), 0, "never", hoisted)};`,
        "type CapturedFactoryWasErased=Expect<Equal<Before,[unknown]>>;",
        "declare const stringPayload: Result0[0]; const wrongNumber: number = stringPayload;",
        "declare const numberPayload: Result1[0]; const wrongString: string = numberPayload;",
        "declare const propsPayload: Result2[0]; const wrongProps: string = propsPayload;",
      ].join("\n");
      const fixture = fileURLToPath(import.meta.url);
      const helperFile = fixture + ".d.ts";
      const options: ts.CompilerOptions = {
        strict: true,
        noEmit: true,
        types: [],
        skipLibCheck: false,
        target: ts.ScriptTarget.ESNext,
        exactOptionalPropertyTypes,
      };
      const host = ts.createCompilerHost(options);
      const readFile = host.readFile.bind(host);
      host.readFile = (file) =>
        file === fixture ? body : file === helperFile ? helpers : readFile(file);
      const program = ts.createProgram([fixture, helperFile], options, host);
      const actual = ts.getPreEmitDiagnostics(program).map((d) => ({
        file: d.file?.fileName,
        code: d.code,
        category: d.category,
        start: d.start,
        length: d.length,
        message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
      }));
      const expected = [
        ["wrongNumber", "string", "number"],
        ["wrongString", "number", "string"],
        ["wrongProps", "boolean", "string"],
      ].map(([name, from, to]) => ({
        file: fixture,
        code: 2322,
        category: ts.DiagnosticCategory.Error,
        start: body.indexOf(name!),
        length: name!.length,
        message: `Type '${from}' is not assignable to type '${to}'.`,
      }));
      assert.deepEqual(actual, expected);
    });
  }
}
