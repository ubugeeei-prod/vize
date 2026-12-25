/**
 * The ids the shared hooks can claim under Bun's bundler. unplugin registers
 * its Bun `onResolve` and `onLoad` callbacks for every module (`.*`); Bun
 * evaluates a filter natively, so narrowing it keeps every other import off
 * the JavaScript thread. A `<style src>` module's path sits beside its src
 * file (styleRequestId).
 */
export const BUN_LOAD_FILTER = /\.(?:vue|[jt]sx|tsrx)(?:$|\?)|\.__vize_style_\d+\?/;
/** Only `?vue&type=style` requests resolve through the plugin. */
export const BUN_RESOLVE_FILTER = /\?vue(?:&|$)/;

interface BunFilterOptions {
  filter: RegExp;
  namespace?: string;
}

type BunHook = (options: BunFilterOptions, callback: unknown) => unknown;

function isMatchAll(filter: RegExp): boolean {
  return filter.source === ".*" && filter.flags === "";
}

/** Bun's bundler builder with unplugin's match-all filters narrowed. */
export function narrowBunFilters<T extends object>(build: T): T {
  const narrow = (hook: BunHook, filter: RegExp): BunHook => {
    return (options, callback) =>
      hook(isMatchAll(options.filter) ? { ...options, filter } : options, callback);
  };
  return new Proxy(build, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      const hook = (value as BunHook).bind(target);
      if (key === "onLoad") return narrow(hook, BUN_LOAD_FILTER);
      if (key === "onResolve") return narrow(hook, BUN_RESOLVE_FILTER);
      return hook;
    },
  });
}
