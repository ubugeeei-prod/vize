import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Nitro must see the same external Vue runtime from Nuxt's entry and from
// Vize-compiled SFC chunks. Nuxt 4's Rolldown server build otherwise inlines
// Vue into its entry while Nitro externalizes Vue from the async SFC chunks.
const VUE_SSR_EXTERNAL = ["vue", "vue/server-renderer", "@vue/server-renderer"] as const;
const VUE_RUNTIME_PACKAGES = [
  "@vue/reactivity",
  "@vue/runtime-core",
  "@vue/runtime-dom",
  "@vue/shared",
] as const;

function packageDirectory(from: string, name: string): string | undefined {
  try {
    return dirname(
      realpathSync(createRequire(join(from, "package.json")).resolve(`${name}/package.json`)),
    );
  } catch {
    return undefined;
  }
}

/**
 * Dedupe makes Vite resolve a package from the project, whoever imports it. The
 * project can also hold an `@vue/*` copy that its `vue` does not use, such as
 * the one another dependency pins, and Vue would then run on that copy. So an
 * `@vue/*` package is deduped only where the project resolves Vue's own copy.
 */
export function dedupeVueRuntimePackages(
  vite: { resolve?: { dedupe?: string[] } },
  rootDir: string,
): void {
  vite.resolve ||= {};
  const dedupe = new Set(vite.resolve.dedupe ?? []);
  dedupe.add("vue");
  const vue = packageDirectory(rootDir, "vue");
  const runtime = vue && packageDirectory(vue, "@vue/runtime-dom");
  for (const name of VUE_RUNTIME_PACKAGES) {
    // A strict install lets only the runtime itself resolve its dependencies.
    const own =
      vue && (packageDirectory(vue, name) ?? (runtime && packageDirectory(runtime, name)));
    if (own && own === packageDirectory(rootDir, name)) dedupe.add(name);
  }
  vite.resolve.dedupe = [...dedupe];
}

type NuxtViteBuild = {
  rollupOptions?: unknown;
  rolldownOptions?: {
    external?: unknown;
  };
};

type NuxtServerViteConfig = {
  build?: NuxtViteBuild;
  environments?: Record<string, { build?: NuxtViteBuild }>;
};

function ssrRolldownOptions(config: NuxtServerViteConfig): NuxtViteBuild["rolldownOptions"] {
  if (!config.environments) return config.build?.rolldownOptions;

  const ssr = config.environments.ssr;
  if (!ssr) return;

  const sharedOptions = config.build?.rolldownOptions;
  const serverOptions = ssr.build?.rolldownOptions;
  if (!sharedOptions && !serverOptions) return;

  // Nuxt's environment hook shares the root build with client and Nitro builds.
  // Own both nested objects before adding rules that belong only to SSR.
  ssr.build = {
    ...ssr.build,
    rolldownOptions: { ...sharedOptions, ...serverOptions },
  };
  return ssr.build.rolldownOptions;
}

export function externalizeVueRuntimeForNuxtSsr(config: NuxtServerViteConfig): void {
  const rolldownOptions = ssrRolldownOptions(config);
  if (!rolldownOptions) return;

  const previous = rolldownOptions.external;
  if (typeof previous === "function") {
    rolldownOptions.external = (id: string, ...args: unknown[]) =>
      VUE_SSR_EXTERNAL.some((specifier) => specifier === id) || previous(id, ...args);
    return;
  }

  const existing = previous == null ? [] : Array.isArray(previous) ? previous : [previous];
  rolldownOptions.external = [...new Set([...existing, ...VUE_SSR_EXTERNAL])];
}
