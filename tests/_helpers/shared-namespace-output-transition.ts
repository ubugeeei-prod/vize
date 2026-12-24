/**
 * Move batch projections across the shared namespace import.
 *
 * A generated module used to spell every shared helper as an import type of
 * its own. It now imports the helper module once, right before its default
 * export, and qualifies each helper with that name. An `__EmitProps` that a
 * published declaration can name keeps its import type.
 */
import assert from "node:assert/strict";

const module = String.raw`(vize:virtual-ts|vize\/virtual-ts)`;
const namespaceImport = new RegExp(`import type \\* as __vize_shared from '${module}';\n`);
const importType = new RegExp(String.raw`import\("${module}"\)\.(?!__EmitProps<)`, "g");
// The two uses inside a template function, which no declaration can name.
const inferredEmitProps = new RegExp(
  String.raw`(\) => |<)import\("${module}"\)\.__EmitProps<(?=E>|\(__vize_emit_bound_)`,
  "g",
);
// The named export, when a component has one, or the anonymous assignment.
const defaultExport =
  /(?:declare const [^\n]+: typeof __vize_component__;\n)?export default [^\n]+;\n$/;

/** Historical oracles: spell each shared helper as an import type again. */
export function beforeSharedNamespace(source: string): string {
  const match = namespaceImport.exec(source);
  if (match === null) {
    assert(!source.includes("__vize_shared."), "every reference has its import");
    return source;
  }
  return source
    .replace(namespaceImport, () => "")
    .replaceAll("__vize_shared.", () => `import("${match[1]}").`);
}

/** Recorded predecessors: import the namespace once and qualify each helper. */
export function forwardSharedNamespace(source: string): string {
  let name: string | undefined;
  const qualified = source
    .replace(inferredEmitProps, (_text, lead: string, module: string) => {
      name = module;
      return `${lead}__vize_shared.__EmitProps<`;
    })
    .replace(importType, (_text, module: string) => {
      name = module;
      return "__vize_shared.";
    });
  if (name === undefined) return source;
  assert.match(qualified, defaultExport);
  return qualified.replace(
    defaultExport,
    (text) => `import type * as __vize_shared from '${name}';\n${text}`,
  );
}
