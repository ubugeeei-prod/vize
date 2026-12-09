import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (file: string) =>
  fs.readFileSync(path.join(root, "crates/vize_canon/src/virtual_ts/scope", file), "utf8");
const navigation = read("component_event_navigation.rs");
const checks = navigation.slice(
  navigation.indexOf("fn emit_event_name_checks("),
  navigation.indexOf("fn emit_resolved_events("),
);
const keys = read("component_event_navigation/listener_keys.rs");
// Read the actual producer's type fragments; the Rust project test covers
// generation, while this test isolates their installed Vue type semantics.
const start = /"(\{indent\}const __vize_event_keys_[^\n]+)"/u.exec(checks);
const end = /"(, \{component\}> = \{\{\\n)"/u.exec(checks);
const surface = /"(\{listener_keys\}<\{component\}>)"/u.exec(keys);
const inherited = /"( & \{\{ \[K in keyof \{fallthrough_props\}[^\n]+)"/u.exec(keys);
const aliasStart = /"(  type \{CHECKED_LISTENER_KEYS\}<E, C> = [^\n]+)"/u.exec(keys);
const openRoot = /"(string extends keyof \{fallthrough_props\}<C> \? 0 : )"/u.exec(keys);
const surfaceKeys = /ts\.push_str\("(keyof \()"\)/u.exec(keys);
const aliasEnd = /ts\.push_str\(\s*"(\) : 0\][^\n]+)"/u.exec(keys);
assert.ok(start && end && surface && inherited && aliasStart && openRoot && surfaceKeys && aliasEnd);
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
  fill(surface[1]!, component) + (fallthrough ? fill(inherited[1]!, component) : "");
// The relation each template scope declares once, with Vue's public props.
function relation(fallthrough: boolean) {
  return `type $VueVNodeProps = import("vue").VNodeProps;
type $VueAllowedComponentProps = import("vue").AllowedComponentProps;
type $VueComponentCustomProps = import("vue").ComponentCustomProps;
${fill(aliasStart[1]!, "C").trimStart()}${fallthrough ? fill(openRoot[1]!, "C") : ""}${unescape(surfaceKeys[1]!)}${eventSurface("C", fallthrough)}${unescape(aliasEnd[1]!)}`;
}
function declaration(component: string, fallthrough: boolean) {
  return (
    fill(start[1]!, `typeof ${component}`).replaceAll("{indent}", "").replaceAll("{idx}", component) +
    eventSurface(`typeof ${component}`, fallthrough) +
    fill(end[1]!, `typeof ${component}`)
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
${relation(fallthrough)}
${declaration("Loose", fallthrough)} "onClick": undefined as never, "onAnything": undefined as never };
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
    const file = path.join(root, "npm/cli/__augmented_event_keys_test__.ts");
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
