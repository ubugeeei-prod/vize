import { isAbsolute } from "node:path";

interface ResolveContext {
  environment?: object;
  resolve(
    source: string,
    importer: string | undefined,
    options: object,
  ): Promise<{ id: string } | null>;
}

/** Vite's spelling of a virtual id in an import that plugins do not rewrite. */
const VIRTUAL_REQUEST_PREFIX = "/@id/__x00__";

/** Sets one load of a page's metadata apart from the previous one. */
const REVISION_PARAMETER = "vize-page-meta";

/** `Page.vue?macro=true`, and the revisions of Vize's module behind it. */
const PAGE_META_REQUEST_RE = new RegExp(
  `\\.vue\\?(?:macro=true(?:&${REVISION_PARAMETER}=\\d+)?|${REVISION_PARAMETER}=\\d+&macro=true)$`,
);
const PAGE_META_MODULE_ID_RE = /\.vue\?macro=true$/;

/** @vitejs/plugin-vue's id for a page's `definePageMeta()` module: the file itself. */
export function toNuxtPageMetaModuleId(vizeId: string): string | null {
  const fileId = vizeId.slice(1);
  return vizeId.startsWith("\0") && isAbsolute(fileId) && PAGE_META_MODULE_ID_RE.test(fileId)
    ? fileId
    : null;
}

/** A request for Vize's own module, which keeps its virtual id. */
export function toVizePageMetaModuleId(source: string): string | null {
  const id = source.startsWith("\0")
    ? source
    : source.startsWith(VIRTUAL_REQUEST_PREFIX)
      ? `\0${source.slice(VIRTUAL_REQUEST_PREFIX.length)}`
      : null;
  return id && isAbsolute(id.slice(1)) ? id : null;
}

/**
 * Nuxt, Vite and Nuxt's server runner all key a page's `?macro=true` module
 * on @vitejs/plugin-vue's id, the page file with that query: Vite invalidates
 * it when the file changes, Nuxt adds it to the page's hot update and tells
 * its runner to forget it. Vize serves the module under a virtual id that
 * belongs to no file, so an edited `definePageMeta()` reached neither the
 * browser nor the server renderer until the dev server restarted.
 *
 * This gives the request the file's id again. That module re-exports Vize's,
 * asked for under a new revision each time it loads, so nothing downstream
 * keeps the metadata of an earlier save.
 */
export function createNuxtPageMetaModulePlugin() {
  let revision = 0;
  const fallbackEnvironment = {};
  const ownedModules = new WeakMap<object, Set<string>>();
  const ownedIds = (context: object): Set<string> => {
    const environment = (context as { environment?: object }).environment ?? fallbackEnvironment;
    let ids = ownedModules.get(environment);
    if (!ids) ownedModules.set(environment, (ids = new Set()));
    return ids;
  };

  return {
    name: "vizejs:nuxt-page-meta-module",
    apply: "serve" as const,
    enforce: "pre" as const,
    resolveId: {
      order: "pre" as const,
      filter: { id: PAGE_META_REQUEST_RE },
      async handler(
        this: ResolveContext,
        source: string,
        importer: string | undefined,
        options: object | undefined,
      ): Promise<string | undefined> {
        // Vize's resolver would name the page file for its own module.
        const vizeId = toVizePageMetaModuleId(source);
        if (vizeId) return vizeId;
        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
        const id = resolved && toNuxtPageMetaModuleId(resolved.id);
        if (id) ownedIds(this).add(id);
        else ownedIds(this).delete(resolved?.id ?? source);
        return id ?? undefined;
      },
    },
    load: {
      filter: { id: PAGE_META_MODULE_ID_RE },
      handler(this: object, id: string): string | undefined {
        if (id.startsWith("\0") || !ownedIds(this).has(id)) return;
        // Nuxt 3 moves a trailing &macro=true to the front of the query.
        const file = id.slice(0, -"?macro=true".length);
        const request = `${VIRTUAL_REQUEST_PREFIX}${file}?${REVISION_PARAMETER}=${++revision}&macro=true`;
        return `export { default } from ${JSON.stringify(request)}\n`;
      },
    },
  };
}
