import type { Compilation, Compiler, LoaderContext } from "@rspack/core";

type Resource = Pick<LoaderContext, "_compilation" | "resourcePath">;
type Entries<T> = WeakMap<Compilation, Map<string, { source: string; value: T }>>;

function release<T>(entries: Entries<T>, compilation: Compilation) {
  entries.delete(compilation);
  for (const child of compilation.children ?? []) release(entries, child);
}

/** Keep at most one input per file while the current module graph is being built. */
export function createStyleCache<T>() {
  const compilers = new WeakMap<Compiler, { entries: Entries<T> }>();
  const standalone: Entries<T> = new WeakMap();

  function entriesFor(compilation: Compilation) {
    // runAsChild skips child done. Only the root's stats cover the entire tree,
    // even if the loader ran exclusively in a child.
    const compiler = compilation.compiler?.root ?? compilation.compiler;
    if (!compiler) return standalone;
    const existing = compilers.get(compiler);
    if (existing) return existing.entries;

    const cache: { entries: Entries<T> } = { entries: new WeakMap() };
    compiler.hooks.done.tap("VizeStyleCache", ({ compilation }) => {
      release(cache.entries, compilation);
    });
    // Fatal failures have no stats. Discard this compiler's entries only.
    compiler.hooks.failed.tap("VizeStyleCache", () => {
      cache.entries = new WeakMap();
    });
    compilers.set(compiler, cache);
    return cache.entries;
  }

  return {
    get(loader: Resource, source: string) {
      const compilation = loader._compilation;
      if (!compilation) return;
      const entry = entriesFor(compilation).get(compilation)?.get(loader.resourcePath);
      return entry && entry.source === source ? entry.value : undefined;
    },
    set(loader: Resource, source: string, value: T) {
      const compilation = loader._compilation;
      if (!compilation) return;
      const entries = entriesFor(compilation);
      let files = entries.get(compilation);
      if (!files) {
        files = new Map();
        entries.set(compilation, files);
      }
      files.set(loader.resourcePath, { source, value });
    },
  };
}
