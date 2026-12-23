/** The host callers that start project code on the Node.js or Bun found by Carton. */
export const jsRuntimeHostCallers = [
  "crates/vize/src/commands/build/runner/preprocess.rs",
  "crates/vize_patina/src/rules/ecosystem/tailwind/design_system/worker.rs",
] as const;

/** Admit the single runtime import at its reviewed host callers. */
export function withoutJsRuntimeHostImport(source: string, file: string): string {
  if (!(jsRuntimeHostCallers as readonly string[]).includes(file)) return source;
  const declaration = /^use vize_carton::js_runtime::JsRuntime;$/gmu;
  if ([...source.matchAll(declaration)].length !== 1) return source;
  return source.replace(declaration, "host_js_runtime");
}
