import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "typescript";

const root = new URL("../../", import.meta.url);
const read = (path: string) => fs.readFileSync(new URL(path, root), "utf8");
const source = read(
  "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance.rs",
);
const strings = (text: string) =>
  [...text.matchAll(/cstr!\(\s*("(?:[^"\\]|\\.)*")/gu)].map((m) => JSON.parse(m[1]!) as string);
const format = (text: string, values: Record<string, string | number>) =>
  text
    .replaceAll("{{", "\u0001")
    .replaceAll("}}", "\u0002")
    .replace(/\{(\w+)\}/gu, (_, key: string) => {
      assert.ok(key in values, key);
      return String(values[key]);
    })
    .replaceAll("\u0001", "{")
    .replaceAll("\u0002", "}");
const body = (name: string) => source.split(`fn ${name}(`)[1]!.split("\n}\n")[0]!;
const capture = strings(body("capture"))[0]!;
const pair = strings(body("factory"));
assert.equal(pair.length, 2);
const gate = read("crates/vize_canon/src/virtual_ts/scope/component_events/emit_props_gate.rs");
const constant = (name: string) =>
  JSON.parse(
    gate.match(new RegExp(`const ${name}: &str = ("(?:[^"\\\\]|\\\\.)*");`, "u"))![1]!,
  ) as string;
const aliases = constant("GATE_ALIASES")
  .replace("{closed_aliases}", constant("CLOSED_EMIT_ALIASES"))
  .replaceAll("{closed}", "__vize_emit_closed")
  .replaceAll("{closed_factory}", "__vize_emit_closed_factory")
  .replaceAll("{emit_props_factory}", "$EmitPropsFactory");
const d = "crates/vize_canon/src/virtual_ts/helpers/declarations/";
const ownership = ["$ComponentMetadataKeys", "$ComponentOwnKeys", "$UnownedComponentAttrs"]
  .map((name) =>
    read("crates/vize_canon/src/virtual_ts/component_prop_helpers.txt")
      .split("\n")
      .find((line) => line.startsWith(`type ${name}<`))!,
  )
  .join("\n");
const helpers =
  ["core-types.d.ts.txt", "emit-overloads.d.ts.txt", "emit-props.d.ts.txt"]
    .map((name) => read(d + name))
    .join("\n") +
  "\ntype $PublicComponentInputProps = {};\n" +
  ownership +
  "\n" +
  read(d + "emit-inference.d.ts.txt") +
  "\n" +
  read(d + "shared-listener-args.d.ts.txt")
    .trimEnd()
    .split("\n")
    .slice(1, -1)
    .map((line) => line.replace(/^  /u, "").replace("export type ", "type "))
    .join("\n");
const listener = strings(
  read("crates/vize_canon/src/virtual_ts/scope/component_events/listener_contract.rs")
    .split("pub(super) fn listener_args(")[1]!
    .split("\n}\n")[0]!,
);
const args = (props: string) =>
  format(listener[1]!, {
    props,
    prop_key: "onFooBar",
    missing: "unknown[]",
  });
const frameBody = body("args_frame");
const frame = strings(frameBody);
const close = frameBody.match(/\n\s*"(\) : [^"]*)",/u)![1]!;
const inferred = (i: number) =>
  format(frame[2]!, {
    args: args(format(frame[0]!, { usage_idx: i })),
    emit_args: args(format(frame[1]!, { emit_props: "__EmitProps", usage_idx: i })),
  }) +
  `typeof __vize_emit_props_${i} extends {readonly __vizeLooseListener: unknown[]} ? unknown[] : typeof __vize_emit_props_${i} extends {onFooBar?:(...args:infer A)=>any} ? A : unknown[]` +
  close;
const controls = JSON.parse(
  read("tests/_fixtures/tooling/bound-constructor-factory-controls.json"),
) as {
  shapes: { name: string; component: string; props: string; expected: string }[];
  guards: { name: string; component: string; library: string }[];
};
const factory = (library: string, i: number) => {
  const resolve = format(pair[0]!, {
    resolver: "__vize_emit_resolver",
    library,
    component_ref: "C",
  });
  return `const __vize_emit_factory_${i} = ${format(pair[1]!, { resolve })};`;
};
const input = (library: string, i: number) =>
  format(capture, {
    input: `__vize_emit_input<${library},typeof C,typeof __vize_emit_factory_${i}.original>`,
    library,
    component_ref: "C",
    usage_idx: i,
  });
for (const exactOptionalPropertyTypes of [false, true]) {
  for (const guarded of [false, true]) {
    void test(`actual factory capture preserves all contracts (guarded:${guarded}, exact:${exactOptionalPropertyTypes})`, () => {
      let text =
        "export {};\n" +
        helpers +
        "\n" +
        aliases +
        "type Equal<A,B>=(<T>()=>T extends A?1:2) extends (<T>()=>T extends B?1:2)?true:false; type Expect<T extends true>=T;\n";
      const negatives: { name: string; from: string }[] = [];
      for (const [i, shape] of controls.shapes.entries()) {
        const props =
          shape.expected === '"one"'
            ? shape.props
            : shape.props.replaceAll("'one'", `__vize_emit_captured_${i}`);
        const call = `(undefined as unknown as ${input("false", i)})(${props})`;
        text +=
          `namespace Shape${i} {\ndeclare const C:${shape.component};\ndeclare const ready:boolean;\ndeclare const __vize_emit_captured_${i}:string;\n` +
          `// @ts-ignore Inference-only factory; canonical props own diagnostics.\n${factory("false", i)}\n` +
          `const __vize_emit_props_${i}=${guarded ? `(void 0,()=>{if(ready)return ${call};return undefined as never;})()` : call};\n` +
          `// @ts-ignore Inference-only instance; canonical props own diagnostics.\nconst __vize_emit_instance_${i}=new (undefined as unknown as (typeof __vize_emit_props_${i} extends {readonly __vizeBoundProps:[unknown]} ? typeof C : new(props:unknown)=>{}))(undefined as unknown as (typeof __vize_emit_props_${i} extends {readonly __vizeBoundProps:[infer A]}?A:never));\n` +
          `type Inferred=${inferred(i)};\ntype Contract=$ListenerContract<false,$UsagePropsBox<typeof C>,$UsageEmitPropsBox<typeof C>,[],'onFooBar',never,Inferred,false>;\n` +
          `type Check=Expect<Equal<Contract['event'],${shape.expected}>>;\ndeclare const event:Contract['event'];\nconst wrong${i}:never=event;\n}\n`;
        negatives.push({
          name: `wrong${i}`,
          from: shape.expected,
        });
      }
      for (const [i, guard] of controls.guards.entries()) {
        text +=
          `namespace Guard${i}{\ndeclare const C:${guard.component};\n` +
          `// @ts-ignore Inference-only factory; canonical props own diagnostics.\n${factory(guard.library, i)}\n` +
          `type Before=__vize_emit_input<${guard.library},typeof C,typeof __vize_emit_factory_${i}.original>;\n` +
          `type After=${input(guard.library, i)};type Check=Expect<Equal<Before,After>>;\n}\n`;
      }
      const fixture = fileURLToPath(import.meta.url);
      const options: ts.CompilerOptions = {
        strict: true,
        noEmit: true,
        types: [],
        skipLibCheck: false,
        target: ts.ScriptTarget.ESNext,
        exactOptionalPropertyTypes,
      };
      const host = ts.createCompilerHost(options);
      const oldRead = host.readFile.bind(host);
      host.readFile = (file) => (file === fixture ? text : oldRead(file));
      const actual = ts
        .getPreEmitDiagnostics(ts.createProgram([fixture], options, host))
        .map((diag) => ({
          file: diag.file?.fileName,
          code: diag.code,
          category: diag.category,
          start: diag.start,
          length: diag.length,
          message: ts.flattenDiagnosticMessageText(diag.messageText, "\n"),
        }));
      assert.deepEqual(
        actual,
        negatives.map(({ name, from }) => ({
          file: fixture,
          code: 2322,
          category: ts.DiagnosticCategory.Error,
          start: text.indexOf(name),
          length: name.length,
          message: `Type '${from}' is not assignable to type 'never'.`,
        })),
      );
    });
  }
}
