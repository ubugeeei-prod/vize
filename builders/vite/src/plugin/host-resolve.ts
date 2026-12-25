/**
 * The questions `resolveId` asks the host's resolver, and how often it asks.
 *
 * A build answers each question once per build and environment. A dev server
 * asks again on every `resolveId` call, since a file can appear or disappear
 * between two requests, but asks each question once within one call.
 */

import type { VizePluginState } from "./state.ts";

export type ViteResolveOptions = { skipSelf: boolean };
export type ViteResolveResult = { id: string; external?: boolean } | null;

export interface HostResolveContext {
  environment?: { name?: string };
  resolve(id: string, importer?: string, options?: ViteResolveOptions): Promise<ViteResolveResult>;
}

/** One answer per build and environment for `key`; the dev server can change it. */
export function oncePerBuild(
  ctx: HostResolveContext,
  state: VizePluginState,
  key: unknown[],
  resolve: () => Promise<ViteResolveResult>,
): Promise<ViteResolveResult> {
  if (state.server !== null) return resolve();
  const cache = (state.viteResolveCache ??= new Map());
  const cacheKey = JSON.stringify([ctx.environment?.name ?? null, ...key]);
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  const pending = resolve().catch((error: unknown) => {
    cache.delete(cacheKey);
    throw error;
  });
  cache.set(cacheKey, pending);
  return pending;
}

export function resolveWithVite(
  ctx: HostResolveContext,
  state: VizePluginState,
  id: string,
  importer?: string,
  options?: ViteResolveOptions,
): Promise<ViteResolveResult> {
  const key = ["resolve", id, importer ?? null, options?.skipSelf ?? false];
  return oncePerBuild(ctx, state, key, () => ctx.resolve(id, importer, options));
}

/**
 * `ctx` for one `resolveId` call, asking the host each distinct question once.
 * A `vue` import from an SFC asks the same question twice on its way through
 * `resolveIdHook`: whether the project pins the runtime, and then the answer.
 */
export function resolvingOncePerCall<Environment>(ctx: {
  environment?: Environment;
  resolve: HostResolveContext["resolve"];
}): { environment?: Environment; resolve: HostResolveContext["resolve"] } {
  const answers = new Map<string, Promise<ViteResolveResult>>();
  return {
    environment: ctx.environment,
    resolve(id, importer, options) {
      const key = JSON.stringify([id, importer ?? null, options?.skipSelf ?? null]);
      let answer = answers.get(key);
      if (!answer) {
        answer = ctx.resolve(id, importer, options);
        answers.set(key, answer);
      }
      return answer;
    },
  };
}
