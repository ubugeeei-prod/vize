import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "typescript";

const root = new URL("../../", import.meta.url);
const read = (path: string) => fs.readFileSync(new URL(path, root), "utf8");
const strings = (text: string) =>
  [...text.matchAll(/cstr!\(\s*("(?:[^"\\]|\\.)*")/gu)].map((m) => JSON.parse(m[1]!) as string);
const format = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{\{|\}\}|\{(\w+)\}/gu, (token, key: string | undefined) => {
    if (token === "{{") return "{";
    if (token === "}}") return "}";
    assert.ok(key && key in values, key);
    return String(values[key]);
  });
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

const functionBody = (source: string, name: string) =>
  source.split(`fn ${name}(`)[1]!.split("\n}\n")[0]!;
const shared = read("crates/vize_canon/src/virtual_ts/expressions/constructor_inference.rs");
const bound = read(
  "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance.rs",
);
const argumentsSource = read(
  "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance/arguments.rs",
);
const constructor = strings(functionBody(shared, "constructor_type"))[0]!;
const eligibility = strings(functionBody(shared, "eligible_type"))[0]!;
const pair = JSON.parse(shared.match(/const PAIR: &str = ("(?:[^"\\]|\\.)*");/u)![1]!) as string;
const frame = strings(functionBody(argumentsSource, "frame"));
assert.equal(frame.length, 4);
const frameOpen = JSON.parse(argumentsSource.match(/String::from\(("\(\[")\)/u)![1]!) as string;
const explicit = JSON.parse(
  argumentsSource.match(/let explicit = ("(?:[^"\\]|\\.)*");/u)![1]!,
) as string;
const macroStrings = (source: string) =>
  [...source.matchAll(/"(?:[^"\\]|\\.)*"/gu)].map((m) => JSON.parse(m[0]) as string);
const gatedOpen = macroStrings(functionBody(bound, "append_gated_call"))[0]!;
const guardedOpen = macroStrings(functionBody(bound, "append_guarded_input"))[0]!;
const callClose = macroStrings(functionBody(bound, "append_call_close"));
assert.equal(callClose.length, 3);
const controls = JSON.parse(
  read("tests/_fixtures/tooling/bound-constructor-witness-controls.json"),
) as {
  shapes: {
    name: string;
    component: string;
    props: string;
    expected: string;
    negativeMessage: string;
  }[];
};

function literal(source: string, inference: boolean) {
  const file = ts.createSourceFile(
    "props.ts",
    `(${source})`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const statement = file.statements[0];
  assert.ok(
    statement &&
      ts.isExpressionStatement(statement) &&
      ts.isParenthesizedExpression(statement.expression),
  );
  const object = statement.expression.expression;
  assert.ok(ts.isObjectLiteralExpression(object));
  return (
    "{\n" +
    (inference ? "" : '...{} as {"onFooBar":never},\n') +
    object.properties
      .map((prop) => {
        assert.ok(ts.isPropertyAssignment(prop));
        const callback =
          ts.isArrowFunction(prop.initializer) || ts.isFunctionExpression(prop.initializer);
        const comment = callback
          ? "Inference-only callback prop; mapped prop owner checks diagnostics."
          : "Inference-only prop; the canonical component-props call owns diagnostics.";
        return (
          (inference ? `// @ts-ignore ${comment}\n` : "") +
          `${JSON.stringify(prop.name.getText(file).replace(/^['"]|['"]$/gu, ""))}: ${prop.initializer.getText(file)},\n`
        );
      })
      .join("") +
    "}"
  );
}

for (const exactOptionalPropertyTypes of [false, true]) {
  for (const guarded of [false, true]) {
    void test(`actual constructor witness preserves complete payload packets (guarded:${guarded}, exact:${exactOptionalPropertyTypes})`, () => {
      let text =
        "export {};\n" +
        helpers +
        "\n" +
        aliases +
        "type Equal<A,B>=(<T>()=>T extends A?1:2) extends (<T>()=>T extends B?1:2)?true:false;type Expect<T extends true>=T;\n";
      for (const [i, shape] of controls.shapes.entries()) {
        const props =
          shape.expected === '"one"'
            ? shape.props
            : shape.props.replaceAll("'one'", `__vize_emit_captured_${i}`);
        const values = {
          indent: "",
          library: "false",
          component_ref: "C",
          component: "C",
          emit_props: `__vize_emit_props_${i}`,
          usage_idx: i,
          resolver: "__vize_emit_resolver",
          input: "__vize_emit_input",
          pair,
          constructor: format(constructor, { component: "C" }),
        };
        const open = format(gatedOpen, values);
        const split = open.indexOf(` const __vize_emit_props_${i} = `);
        assert.ok(split > 0);
        const prefix = guarded
          ? open.slice(0, split) +
            `\nconst __vize_emit_props_${i} = (void 0, () => {\n` +
            format(guardedOpen, { ...values, guard: "ready" })
          : open;
        const expression =
          prefix +
          literal(props, true).slice(0, -1) +
          format(callClose[1]!, values) +
          literal(props, false) +
          callClose[2]! +
          (guarded ? "return undefined as never;\n})();\n" : "");
        const argsValues: Record<string, string | number> = {
          is_any: "$IsAny",
          listener: "$ListenerArgs",
          emit_props: "__EmitProps",
          prop_key: '"onFooBar"',
          raw: "never",
          library: "false",
          component: "C",
          usage_idx: i,
        };
        argsValues.props = format(frame[0]!, argsValues);
        argsValues.emits = format(frame[1]!, argsValues);
        argsValues.explicit = explicit;
        argsValues.owns = format(frame[2]!, argsValues);
        argsValues.eligible = format(eligibility, argsValues);
        const factoryArgs = `typeof __vize_emit_props_${i}.emitted extends {readonly __vizeLooseListener:infer __L extends unknown[]} ? unknown[] : typeof __vize_emit_props_${i}.emitted extends {onFooBar?:(...args:infer __A)=>any} ? __A : unknown[]`;
        const inferred = frameOpen + factoryArgs + format(frame[3]!, argsValues);
        text += `namespace Shape${i} {\ndeclare const C:${shape.component};declare const ready:boolean;declare const __vize_emit_captured_${i}:string;\n// @ts-ignore Existing inference-only factory; canonical props own diagnostics.\n${expression}\ntype Inferred=${inferred};\ntype Contract=$ListenerContract<false,$UsagePropsBox<typeof C>,$UsageEmitPropsBox<typeof C>,[],"onFooBar",never,Inferred,false>;\ntype Check=Expect<Equal<Contract["event"],${shape.expected}>>;\ndeclare const event:Contract["event"];const wrong${i}:never=event;\n}\n`;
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
        controls.shapes.map((shape, i) => ({
          file: fixture,
          code: 2322,
          category: ts.DiagnosticCategory.Error,
          start: text.indexOf(`wrong${i}:`),
          length: `wrong${i}`.length,
          message: shape.negativeMessage,
        })),
      );
    });
  }
}
