import type { Compilation, Compiler, LoaderContext, Stats } from "@rspack/core";

type Resource = Pick<LoaderContext, "_compilation" | "resourcePath">;

/** Keep at most one input per file while the current module graph is being built. */
export function createStyleCache<T>() {
  const compilations = new WeakMap<Compilation, Map<string, { source: string; value: T }>>();
  const registered = new WeakSet<Compiler>();
  const release = (stats: Stats) => {
    compilations.delete(stats.compilation);
  };

  return {
    get(loader: Resource, source: string) {
      const entry = compilations.get(loader._compilation)?.get(loader.resourcePath);
      return entry && entry.source === source ? entry.value : undefined;
    },
    set(loader: Resource, source: string, value: T) {
      const compilation = loader._compilation;
      if (!compilation) return;
      let files = compilations.get(compilation);
      if (!files) {
        files = new Map();
        compilations.set(compilation, files);
        // Rspack 2 can skip seal taps added during loading. Release source text
        // on the compiler's done hook even if stats retain this compilation.
        const compiler = compilation.compiler;
        if (compiler && !registered.has(compiler)) {
          compiler.hooks.done.tap("VizeStyleCache", release);
          registered.add(compiler);
        }
      }
      files.set(loader.resourcePath, { source, value });
    },
  };
}
