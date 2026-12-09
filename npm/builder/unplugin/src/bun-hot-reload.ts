// Vue HMR records for Bun's full-stack dev server (`import.meta.hot`).
import { createHash } from "node:crypto";
import { genHotReloadCode, type HmrMetadata } from "../../shared/hot-reload.ts";
import { hmrImportSnapshot } from "../../shared/module-output.ts";
import { assertInjectableCss } from "./style-dependencies.ts";
import type { CompiledModule, VizeUnpluginOptions } from "./types.ts";

/**
 * Set by the `@vizejs/unplugin/bun/serve` entry only: Bun's dev server is the
 * one Bun host that hot-replaces modules. A symbol keeps it off the public
 * options, so every other build's output is unchanged.
 */
export const BUN_HOT_RELOAD: unique symbol = Symbol.for("vize.unplugin.bun.hotReload");

/** Adapter options with the dev-server flag. */
export type VizeBunServeOptions = VizeUnpluginOptions & { [BUN_HOT_RELOAD]?: boolean };

export function isBunHotReload(options: VizeUnpluginOptions | undefined): boolean {
  return (options as VizeBunServeOptions | undefined)?.[BUN_HOT_RELOAD] === true;
}

/**
 * Bun's dev server drops the default import of a CSS Module stylesheet
 * (`import styles from "./a.module.css"` is a ReferenceError at run time, Bun
 * 1.3 and 1.4; production bundles keep it). In development a component with `<style module>` therefore injects its
 * compiled CSS, whose class names are the ones the compiled `__cssModules`
 * maps, and each re-evaluation replaces that `<style>` element.
 */
export function bunServeInjectsCss(compiled: CompiledModule, filename: string): boolean {
  if (!compiled.styles.some((style) => style.module !== false && !style.src)) return false;
  try {
    assertInjectableCss(compiled.styles, filename);
  } catch (error) {
    throw new Error(
      `[vize] ${filename}: Bun's dev server cannot import CSS Modules, so the CSS of a component with <style module> is injected at run time, where no preprocessor or CSS @import runs. Write this component's styles as plain CSS, or build it with Bun.build or @vizejs/vite-plugin.`,
      { cause: error },
    );
  }
  return true;
}

/**
 * Fingerprints that let Vue rerender a template-only edit in place, as the
 * Rspack and Vite adapters do. CSS Module class names come from style-block
 * offsets, so with CSS Modules the module identity is the script and template
 * hashes rather than the emitted code.
 */
function hmrMetadata(compiled: CompiledModule, code: string): HmrMetadata | undefined {
  const facts = compiled.hmr;
  if (!facts) return undefined;
  const hasCssModules = compiled.styles.some((style) => style.module);
  const identity =
    hasCssModules &&
    typeof compiled.scriptHash === "string" &&
    typeof compiled.templateHash === "string"
      ? JSON.stringify([compiled.scriptHash, compiled.templateHash])
      : code;
  return {
    source: facts.source,
    script: compiled.scriptHash,
    template: compiled.templateHash,
    options: facts.options,
    canRerender: facts.canRerender,
    module: createHash("sha256").update(identity).digest("hex").slice(0, 16),
    styles: JSON.stringify({
      scoped: compiled.hasScoped,
      blocks: compiled.styles.map(({ content, ...style }) => ({
        ...style,
        active: Boolean(style.src || /\S/.test(content)),
      })),
    }),
  };
}

/**
 * Self-accepting HMR boilerplate for a compiled SFC. Bun re-evaluates the
 * module on change; the second `createRecord` fails and the component is
 * rerendered when only its template changed, or reloaded otherwise. Bun
 * requires the literal `import.meta.hot.<api>` form, and a production Vue
 * build installs no `__VUE_HMR_RUNTIME__`. The record is kept in
 * `import.meta.hot.data` rather than a dispose callback.
 */
export function bunHotReloadCode(compiled: CompiledModule, code: string): string {
  const record = genHotReloadCode(
    compiled.scopeId,
    hmrMetadata(compiled, code),
    hmrImportSnapshot(compiled.hmr?.moduleShape) ?? "null",
    "import.meta.hot",
    "_sfc_main",
    "data",
  );
  // Bun numbers import bindings per bundle (`import_vue2` in the page bundle,
  // `import_vue` in a hot update), so an unchanged setup would compare unequal
  // and every template edit would reload the component.
  const setup = "setup: _sfc_main.setup && _sfc_main.setup.toString()";
  if (!record.includes(setup)) throw new Error("[vize] unexpected HMR record shape");
  const stableSetup =
    "setup: _sfc_main.setup && _sfc_main.setup.toString().replace(/\\b(import_[\\w$]*?)\\d*\\b/g, '$1')";
  return `\nif (typeof __VUE_HMR_RUNTIME__ !== "undefined") {${record.replace(setup, () => stableSetup)}\n}\n`;
}
