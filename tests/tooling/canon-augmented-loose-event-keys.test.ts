import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const source = fs.readFileSync(
  path.join(root, "crates/vize_canon/src/virtual_ts/scope/component_event_navigation.rs"),
  "utf8",
);
const checks = source.slice(
  source.indexOf("fn emit_event_name_checks("),
  source.indexOf("fn emit_resolved_events("),
);
// Read the actual producer's type fragments; the Rust project test covers
// generation, while this test isolates their installed Vue type semantics.
const start = /"(\{indent\}const __vize_event_keys_[^\n]+)"/u.exec(checks);
const inherited = /"( & \{\{ \[K in keyof \{fallthrough_props\}[^\n]+)"/u.exec(checks);
const end = /ts\.push_str\(\s*"([^\n]* = \{\\n)"/u.exec(checks);
assert.ok(start && inherited && end);
const unescape = (text: string) => JSON.parse(`"${text}"`) as string;
function declaration(component: string, fallthrough: boolean) {
  return (unescape(start![1]!) + (fallthrough ? unescape(inherited![1]!) : "") + unescape(end![1]!))
    .replaceAll("{indent}", "")
    .replaceAll("{idx}", component)
    .replaceAll("{component_ref}", component)
    .replaceAll("{component_events}", "$ComponentEvents")
    .replaceAll("{listener_keys}", "$ComponentListenerKeys")
    .replaceAll("{fallthrough_props}", "$FallthroughProps")
    .replaceAll("{capitalize}", "Capitalize")
    .replaceAll("{{", "{")
    .replaceAll("}}", "}");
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
${declaration("Loose", fallthrough)} "onClick": undefined as never, "onAnything": undefined as never };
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
