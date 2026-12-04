/** Own typed navigation, abortable loaders, guards, and history for one application or server request. */
import { shallowReadonly, shallowRef, type ShallowRef } from "vue";

import type {
  LoadedRoute,
  RouteLoadContext,
  RouteMap,
  RouteMatch,
  RouteTarget,
} from "./define-route.ts";
import type { RouterHistory } from "./history.ts";
import {
  compileRoutes,
  matchParams,
  readSearch,
  resolvePath,
  resolveSearch,
} from "./route-path.ts";
import { navigationTask } from "./navigation-task.ts";

/** Navigation state preserves the previous loaded route until its replacement succeeds. */
export interface RouterState<Routes extends RouteMap> {
  readonly status: "idle" | "pending" | "success" | "error";
  readonly current: LoadedRoute<Routes> | undefined;
  readonly pending: RouteMatch<Routes> | undefined;
  readonly error: unknown;
}

/** Raw URLs and named, parameter-checked targets accepted by navigation. */
export type RouteLocation<Routes extends RouteMap> = string | URL | RouteTarget<Routes>;

/** A guard can continue, cancel, or redirect before any loader runs. */
export type RouteGuard<Routes extends RouteMap> = (context: {
  readonly from: LoadedRoute<Routes> | undefined;
  readonly to: RouteMatch<Routes>;
  readonly signal: AbortSignal;
}) => void | boolean | RouteLocation<Routes> | Promise<void | boolean | RouteLocation<Routes>>;

/** Terminal result belonging to the operation that initiated navigation. */
export type NavigationResult<Routes extends RouteMap> =
  | { readonly status: "success"; readonly route: LoadedRoute<Routes> }
  | { readonly status: "cancelled" | "superseded" }
  | { readonly status: "error"; readonly error: unknown };

/** A router owns its history and releases it during dispose. Construction does not run loaders. */
export interface Router<Routes extends RouteMap> {
  readonly routes: Routes;
  readonly state: Readonly<ShallowRef<RouterState<Routes>>>;
  readonly resolve: (target: RouteTarget<Routes>) => string;
  readonly navigate: (
    target: RouteLocation<Routes>,
    options?: { readonly replace?: boolean },
  ) => Promise<NavigationResult<Routes>>;
  readonly start: () => Promise<NavigationResult<Routes>>;
  /** Reload the current URL and replace its history entry. */
  readonly reload: () => Promise<NavigationResult<Routes>>;
  /** Move through owned history. Browser history completion arrives asynchronously. */
  readonly go: (delta: number) => void;
  readonly beforeEach: (guard: RouteGuard<Routes>) => () => void;
  readonly cancel: (reason?: unknown) => void;
  readonly dispose: () => void;
}

/** Explicit runtime ports and URL scope for one router. */
export interface RouterOptions {
  readonly history: RouterHistory;
  /** Absolute URL used to resolve a memory history's relative URLs during server rendering. */
  readonly baseURL?: string | URL;
  /** Mount path shared by matching and generated links. Defaults to `/`. */
  readonly basePath?: string;
  /** Maximum guard redirects before returning an error. Defaults to 16. */
  readonly maxRedirects?: number;
}

/** Create a router with an explicit memory or browser history and inferred route names and data. */
export function createRouter<const Routes extends RouteMap>(
  routes: Routes,
  options: RouterOptions,
): Router<Routes> {
  const compiled = compileRoutes(routes);
  const history = options.history;
  const base = new URL(history.current(), options.baseURL ?? "https://router.invalid/");
  const mount = options.basePath ?? "/";
  if (!mount.startsWith("/") || mount.includes("//") || /[?#\\]/.test(mount))
    throw new TypeError("basePath must be an absolute URL pathname");
  const normalizedMount = new URL(mount, base).pathname.replace(/\/$/, "");
  if (normalizedMount !== mount.replace(/\/$/, ""))
    throw new TypeError("basePath must be normalized and URL encoded");
  const maxRedirects = options.maxRedirects ?? 16;
  if (!Number.isSafeInteger(maxRedirects) || maxRedirects < 0)
    throw new RangeError("maxRedirects must be a nonnegative safe integer");
  const state = shallowRef<RouterState<Routes>>({
    status: "idle",
    current: undefined,
    pending: undefined,
    error: undefined,
  });
  const guards = new Set<RouteGuard<Routes>>();
  let revision = 0;
  let active: AbortController | undefined;
  let disposed = false;
  let restoring = false;
  let initial: Promise<NavigationResult<Routes>> | undefined;

  function check(): void {
    if (disposed) throw new Error("Router is disposed");
  }

  function resolve(target: RouteTarget<Routes>): string {
    check();
    const entry = compiled.find((route) => route.name === target.name);
    if (entry === undefined) throw new TypeError(`Unknown route: ${target.name}`);
    const hash = target.hash ? `#${encodeURI(target.hash.replace(/^#/, ""))}` : "";
    return `${normalizedMount}${resolvePath(entry, target.params)}${resolveSearch(target.search)}${hash}`;
  }

  function match(target: RouteLocation<Routes>): {
    match: RouteMatch<Routes>;
    url: URL;
    params: Readonly<Record<string, string | readonly string[] | undefined>>;
  } {
    const href = typeof target === "string" || target instanceof URL ? target : resolve(target);
    const url = new URL(
      href,
      state.value.current === undefined ? base : new URL(state.value.current.href, base),
    );
    if (url.origin !== base.origin)
      throw new TypeError("Router navigation must stay on the same origin");
    if (url.pathname !== normalizedMount && !url.pathname.startsWith(`${normalizedMount}/`))
      throw new Error(`URL is outside router basePath: ${url.pathname}`);
    const pathname = url.pathname.slice(normalizedMount.length) || "/";
    for (const entry of compiled) {
      const params = matchParams(entry, pathname);
      if (params === undefined) continue;
      return {
        url,
        params,
        match: {
          name: entry.name,
          route: entry.route,
          href: `${url.pathname}${url.search}${url.hash}`,
          pathname: url.pathname,
          params,
          search: readSearch(url.searchParams),
          hash: decodeURIComponent(url.hash.slice(1)),
        } as RouteMatch<Routes>,
      };
    }
    throw new Error(`No route matches ${url.pathname}`);
  }

  function cancel(reason: unknown = new DOMException("Navigation canceled", "AbortError")): void {
    const controller = active;
    active = undefined;
    controller?.abort(reason);
    if (state.value.status === "pending")
      state.value = {
        ...state.value,
        status: state.value.current === undefined ? "idle" : "success",
        pending: undefined,
        error: undefined,
      };
  }

  async function navigate(
    target: RouteLocation<Routes>,
    mode: "push" | "replace" | "pop",
  ): Promise<NavigationResult<Routes>> {
    check();
    const currentRevision = ++revision;
    cancel();
    const controller = new AbortController();
    active = controller;
    let next = target;
    try {
      for (let redirects = 0; redirects <= maxRedirects; redirects++) {
        controller.signal.throwIfAborted();
        const matched = match(next);
        state.value = {
          ...state.value,
          status: "pending",
          pending: matched.match,
          error: undefined,
        };
        let redirect: RouteLocation<Routes> | undefined;
        for (const guard of [...guards]) {
          const result = await navigationTask(controller.signal, () =>
            guard({ from: state.value.current, to: matched.match, signal: controller.signal }),
          );
          controller.signal.throwIfAborted();
          if (result === false) {
            cancel();
            return { status: "cancelled" };
          }
          if (result !== undefined && result !== true) {
            redirect = result;
            break;
          }
        }
        if (redirect !== undefined) {
          next = redirect;
          continue;
        }
        const load = matched.match.route.load as
          | ((context: RouteLoadContext<string>) => unknown)
          | undefined;
        const data =
          load === undefined
            ? undefined
            : await navigationTask(controller.signal, () =>
                load({ params: matched.params, url: matched.url, signal: controller.signal }),
              );
        controller.signal.throwIfAborted();
        if (currentRevision !== revision) return { status: "superseded" };
        if (mode === "push") history.push(matched.match.href);
        else history.replace(matched.match.href);
        controller.signal.throwIfAborted();
        if (currentRevision !== revision) return { status: "superseded" };
        const loaded = { ...matched.match, data } as LoadedRoute<Routes>;
        state.value = { status: "success", current: loaded, pending: undefined, error: undefined };
        return { status: "success", route: loaded };
      }
      throw new Error(`Redirect limit exceeded (${maxRedirects})`);
    } catch (error) {
      if (currentRevision !== revision) return { status: "superseded" };
      if (controller.signal.aborted) return { status: "cancelled" };
      state.value = { ...state.value, status: "error", pending: undefined, error };
      return { status: "error", error };
    } finally {
      if (active === controller) active = undefined;
    }
  }

  const stopHistory = history.listen((change) => {
    if (restoring) {
      restoring = false;
      return;
    }
    const leaving = state.value.current?.href;
    const expectedRevision = revision + 1;
    void navigate(change.href, "pop")
      .then((result) => {
        if (
          disposed ||
          revision !== expectedRevision ||
          result.status === "success" ||
          result.status === "superseded" ||
          leaving === undefined
        )
          return;
        if (change.delta === 0) history.replace(leaving);
        else {
          restoring = true;
          history.go(-change.delta);
        }
      })
      .catch((error: unknown) => {
        if (!disposed && revision === expectedRevision)
          state.value = { ...state.value, status: "error", pending: undefined, error };
      });
  });

  return {
    routes,
    state: shallowReadonly(state),
    resolve,
    navigate: (target, navigation) => navigate(target, navigation?.replace ? "replace" : "push"),
    start: async () => {
      check();
      return (initial ??= navigate(history.current(), "replace"));
    },
    reload: () => navigate(history.current(), "replace"),
    go: (delta) => {
      check();
      history.go(delta);
    },
    beforeEach(guard) {
      check();
      guards.add(guard);
      return () => {
        guards.delete(guard);
      };
    },
    cancel,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancel();
      stopHistory();
      history.dispose();
      guards.clear();
    },
  };
}
