// Vue HMR records for Bun's full-stack dev server (`import.meta.hot`).
import { genHotReloadCode } from "../../shared/hot-reload.ts";
import type { VizeUnpluginOptions } from "./types.ts";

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
 * Self-accepting HMR boilerplate for a compiled SFC. Bun re-evaluates the
 * module on change; the second `createRecord` fails and the component is
 * reloaded in place. Bun requires the literal `import.meta.hot.<api>` form,
 * and a production Vue build installs no `__VUE_HMR_RUNTIME__`.
 */
export function bunHotReloadCode(scopeId: string): string {
  const record = genHotReloadCode(scopeId, undefined, "null", "import.meta.hot");
  return `\nif (typeof __VUE_HMR_RUNTIME__ !== "undefined") {${record}\n}\n`;
}
