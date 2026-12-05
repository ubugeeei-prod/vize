type ResolveIdHandler = (this: unknown, id: string, ...args: unknown[]) => unknown;
type ResolveIdHookObject = { handler?: ResolveIdHandler };
type ApplyToEnvironment = (this: unknown, ...args: unknown[]) => unknown;

const VIZE_NUXT_SSR_STYLES_PATCHED = "__vizeNuxtSsrStylesPatched";

export type NuxtSsrStylesVitePlugin = {
  name?: string;
  applyToEnvironment?: ApplyToEnvironment;
  resolveId?: ResolveIdHandler | ResolveIdHookObject;
  [VIZE_NUXT_SSR_STYLES_PATCHED]?: boolean;
};

/** A Vize CSS Module request keeps `.module.<lang>` in its path, ahead of the query. */
const VIZE_CSS_MODULE_STYLE_ID_RE =
  /\.__vize_style_\d+\.module\.(\w+)\?(?:[^?]*&)?type=style(?:&|$)/;
const INLINE_QUERY_RE = /[?&]inline(?:&|$)/;

/**
 * @vitejs/plugin-vue's shape for a CSS Module request, a trailing
 * `lang.module.<lang>`, which Nuxt's style gates classify by. Other ids,
 * including inline style requests, pass as they are.
 */
export function toNuxtStyleRequestId(id: string): string {
  const lang = VIZE_CSS_MODULE_STYLE_ID_RE.exec(id)?.[1];
  if (!lang || INLINE_QUERY_RE.test(id)) return id;
  return `${id}&lang.module.${lang}`;
}

/** The host handler resolves the request it was given; hand Vize its own id back. */
function resolvingAuthoredRequest(context: unknown, hostId: string, id: string): unknown {
  if (!context || typeof context !== "object") return context;
  return new Proxy(context, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      if (key !== "resolve") return value.bind(target);
      return (source: unknown, ...rest: unknown[]) =>
        value.call(target, source === hostId ? id : source, ...rest);
    },
  });
}

function patchResolveId(plugin: unknown): void {
  if (!plugin || typeof plugin !== "object") return;
  const applied = plugin as NuxtSsrStylesVitePlugin;
  if (applied[VIZE_NUXT_SSR_STYLES_PATCHED]) return;
  const hook = applied.resolveId;
  const original = typeof hook === "function" ? hook : hook?.handler;
  if (typeof original !== "function") return;

  const handler: ResolveIdHandler = function (this: unknown, id, ...args) {
    const hostId = toNuxtStyleRequestId(id);
    if (hostId === id) return original.call(this, id, ...args);
    return original.call(resolvingAuthoredRequest(this, hostId, id), hostId, ...args);
  };
  if (typeof hook === "function") applied.resolveId = handler;
  else if (hook) hook.handler = handler;
  applied[VIZE_NUXT_SSR_STYLES_PATCHED] = true;
}

function patchAppliedPlugins(applied: unknown): unknown {
  if (Array.isArray(applied)) {
    for (const plugin of applied) patchAppliedPlugins(plugin);
  } else {
    patchResolveId(applied);
  }
  return applied;
}

/**
 * Nuxt 4.6+ resolves, in the server build, every `type=style` request without
 * exports to an empty module, and tells a style with exports by
 * @vitejs/plugin-vue's id shape. A Vize CSS Module request did not have that
 * shape, so its class map was dropped and the server build failed on the
 * missing default export. Show the plugin each environment gets the request in
 * the shape it classifies by.
 */
export function patchNuxtSsrStylesPlugin(plugin: NuxtSsrStylesVitePlugin | undefined): void {
  if (!plugin || plugin.name !== "ssr-styles" || plugin[VIZE_NUXT_SSR_STYLES_PATCHED]) return;
  const original = plugin.applyToEnvironment;
  if (typeof original !== "function") return;

  plugin.applyToEnvironment = function (this: unknown, ...args: unknown[]) {
    const applied = original.apply(this, args);
    return applied instanceof Promise
      ? applied.then(patchAppliedPlugins)
      : patchAppliedPlugins(applied);
  };
  plugin[VIZE_NUXT_SSR_STYLES_PATCHED] = true;
}
