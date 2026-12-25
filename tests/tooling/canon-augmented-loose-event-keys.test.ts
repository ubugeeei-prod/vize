import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (file: string) =>
  fs.readFileSync(path.join(root, "typechecker/typechecker/src/virtual_ts/scope", file), "utf8");
const navigation = read("component_event_navigation.rs");
const checks = navigation.slice(
  navigation.indexOf("fn emit_event_name_checks("),
  navigation.indexOf("fn emit_resolved_events("),
);
const keys = read("component_event_navigation/listener_keys.rs");
// Read the actual producer's type fragments; the Rust project test covers
// generation, while this test isolates their installed Vue type semantics.
const capture = (text: string, pattern: RegExp) => {
  const value = pattern.exec(text)?.[1];
  assert.ok(value !== undefined, `producer fragment not found: ${pattern}`);
  return value;
};
const start = capture(checks, /"(\{indent\}const __vize_event_keys_[^\n]+)"/u);
const end = capture(checks, /"(, \{component\}> = \{\{\\n)"/u);
const surface = capture(keys, /"(\{listener_keys\}<\{component\}>)"/u);
const inherited = capture(keys, /"( & \{\{ \[K in keyof \{fallthrough_props\}[^\n]+)"/u);
const aliasStart = capture(keys, /"(  type \{CHECKED_LISTENER_KEYS\}<E, C> = [^\n]+)"/u);
const openRoot = capture(keys, /"(string extends keyof \{fallthrough_props\}<C> \? 0 : )"/u);
const surfaceKeys = capture(keys, /ts\.push_str\("(keyof \()"\)/u);
const aliasEnd = capture(keys, /ts\.push_str\(\s*"(\) : 0\][^\n]+)"/u);
const normalScriptMarker = capture(
  read("../generator/component_export.rs"),
  /push_str\("( readonly __vizeNormalScriptEmits: true;)"\)/u,
);
const unescape = (text: string) => JSON.parse(`"${text}"`) as string;
const fill = (text: string, component: string) =>
  unescape(text)
    .replaceAll("{CHECKED_LISTENER_KEYS}", "$CheckedListenerKeys")
    .replaceAll("{listener_keys}", "$ComponentListenerKeys")
    .replaceAll("{fallthrough_props}", "$FallthroughProps")
    .replaceAll("{component}", component)
    .replaceAll("{{", "{")
    .replaceAll("}}", "}");
const eventSurface = (component: string, fallthrough: boolean) =>
  fill(surface, component) + (fallthrough ? fill(inherited, component) : "");
// The relation each template scope declares once, with Vue's public props.
function relation(fallthrough: boolean) {
  return `type $VueVNodeProps = import("vue").VNodeProps;
type $VueAllowedComponentProps = import("vue").AllowedComponentProps;
type $VueComponentCustomProps = import("vue").ComponentCustomProps;
${fill(aliasStart, "C").trimStart()}${fallthrough ? fill(openRoot, "C") : ""}${unescape(surfaceKeys)}${eventSurface("C", fallthrough)}${unescape(aliasEnd)}`;
}
function declaration(component: string, fallthrough: boolean) {
  return (
    fill(start, `typeof ${component}`).replaceAll("{indent}", "").replaceAll("{idx}", component) +
    eventSurface(`typeof ${component}`, fallthrough) +
    fill(end, `typeof ${component}`)
  );
}

for (const fallthrough of [false, true]) {
  test(`unrelated augmentation keeps loose events open (fallthrough=${fallthrough}, #14188)`, () => {
    const content = `import type { Component } from "vue";
import type { $ComponentEvents, $ComponentListenerKeys, $FallthroughProps } from "./virtual-ts.js";
declare module "vue" { interface ComponentCustomProps { hydrateOnIdle?: number | true; onGlobalSave?: () => void } }
type $ComponentAttrCamel<S extends string> = S;
declare const Loose: Component;
declare const Typed: { __vizeRawEmits: { save: (value: number) => void }; __vizeEventMap: {} };
declare const Root: { readonly __vizeComponentMarker: true; readonly __vizeHasFallthroughProps: true; readonly __vizeFallthroughProps?: { onClick?: () => void } };
declare const Emitless: { readonly __vizeComponentMarker: true };
declare const NormalScript: { readonly __vizeComponentMarker: true; ${unescape(normalScriptMarker)} };
${relation(fallthrough)}
${declaration("Loose", fallthrough)} "onClick": undefined as never, "onAnything": undefined as never };
${declaration("NormalScript", fallthrough)} "onFoo": undefined as never };
${declaration("Emitless", fallthrough)} "onVnodeMounted": undefined as never, "onGlobalSave": undefined as never };
${declaration("Emitless", fallthrough).replaceAll("keys_Emitless", "keys_invalid_emitless")} "onFoo": undefined as never }; // error 2353
${declaration("Typed", fallthrough)} "onSave": undefined as never, "onGlobalSave": undefined as never };
${declaration("Typed", fallthrough).replaceAll("keys_Typed", "keys_invalid")} "onBogus": undefined as never }; // error 2353
${
  fallthrough
    ? `${declaration("Root", true)} "onClick": undefined as never, "onGlobalSave": undefined as never };
${declaration("Root", true).replaceAll("keys_Root", "keys_invalid_root")} "onBogus": undefined as never }; // error 2353`
    : ""
}
`;
    // Resolve the SDK and its Vue peer from the same installation. The tooling
    // workspace deliberately tests a different Vue version than the CLI.
    const file = path.join(root, "cli/npm/vize/__augmented_event_keys_test__.ts");
    const options: ts.CompilerOptions = {
      strict: true,
      noEmit: true,
      types: [],
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.Preserve,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      skipLibCheck: false,
    };
    const host = ts.createCompilerHost(options);
    const read = host.readFile.bind(host);
    host.readFile = (target) => (target === file ? content : read(target));
    const program = ts.createProgram([file], options, host);
    const actual = ts.getPreEmitDiagnostics(program).map((diagnostic) => ({
      file: diagnostic.file?.fileName,
      line: diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start!).line,
      code: diagnostic.code,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    }));
    const expected = content.split("\n").flatMap((line, index) => {
      const match = /\/\/ error (\d+)/u.exec(line);
      return match ? [{ file, line: index, code: Number(match[1]) }] : [];
    });
    assert.deepEqual(
      actual.map(({ message: _, ...diagnostic }) => diagnostic),
      expected,
      JSON.stringify(actual),
    );
  });
}
