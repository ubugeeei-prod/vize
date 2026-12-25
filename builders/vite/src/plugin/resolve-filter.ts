import { and, exclude, id, importerId, include, or } from "@rolldown/pluginutils";
import type { Plugin } from "vite";

// A resolver can act on an SFC's imports whatever the specifier. An id-only
// filter would drop bare packages, #imports and relative script dependencies.
// Keep the id side a superset of resolve.ts's fast gate; the handler still
// checks that gate on hosts that ignore this optional composable metadata.
export const RESOLVE_ID_FILTER = [
  include(
    or(
      id(
        /^(?:\0|vize:|\/@fs|vue(?:[/?-]|$)|virtual:vize-styles$)|\.vue|vize-file=|\?macro=true|\?definePage/u,
      ),
      importerId(/^(?:\0|vize:)|\.vue/u),
    ),
  ),
];

export type ResolveHandler = Exclude<NonNullable<Plugin["resolveId"]>, { handler: unknown }>;

const VUE_RUNTIME_IMPORT = /^vue(?:\/dist\/[^?]+\.js)?$/u;

/** Vite's public types still expose only id filters; Rolldown builds read this metadata. */
export function withResolveFilter(handler: ResolveHandler): { handler: ResolveHandler } {
  return Object.assign({ handler }, { filter: RESOLVE_ID_FILTER });
}

/**
 * `hook` for an environment whose host resolver answers a Vue runtime import
 * from the SFCs `importers` matches (see `host-vue-runtime.ts`). The host does
 * not call the hook for those imports, and a host that ignores the filter
 * reaches a handler that leaves them to it as well. Whatever wraps `hook`
 * (a profiler, an inspector) stays in place for every other request.
 */
export function leavingVueImportsToHost(
  hook: NonNullable<Plugin["resolveId"]>,
  importers: RegExp,
): { handler: ResolveHandler } {
  const { handler, ...rest } = typeof hook === "function" ? { handler: hook } : hook;
  const filter: unknown = "filter" in rest ? rest.filter : undefined;
  // An alias may already have rewritten `vue` to its dist entry. Let the host
  // finish that same resolution instead of applying aliases again (#14327).
  const excluded = exclude(and(id(VUE_RUNTIME_IMPORT), importerId(importers)));
  return Object.assign({}, rest, {
    handler: function (source, importer, options) {
      if (VUE_RUNTIME_IMPORT.test(source) && importer !== undefined && importers.test(importer))
        return null;
      return handler.call(this, source, importer, options);
    } satisfies ResolveHandler,
    // A composable filter takes the exclusion first; an object filter cannot
    // be combined with one, and the handler declines those imports instead.
    filter:
      filter === undefined ? [excluded] : Array.isArray(filter) ? [excluded, ...filter] : filter,
  });
}
