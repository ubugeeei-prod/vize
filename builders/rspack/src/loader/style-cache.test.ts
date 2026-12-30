import assert from "node:assert/strict";
import { test } from "node:test";
import type { Compilation, Compiler } from "@rspack/core";
import { createStyleCache } from "./style-cache.ts";

function build() {
  const done: ((stats: { compilation: Compilation }) => void)[] = [];
  const failed: ((error: Error) => void)[] = [];
  const compiler = {
    hooks: {
      done: { tap: (_name: string, fn: (typeof done)[number]) => done.push(fn) },
      failed: { tap: (_name: string, fn: (typeof failed)[number]) => failed.push(fn) },
    },
  } as unknown as Compiler;
  compiler.root = compiler;
  function resource(parent?: Compilation) {
    // runAsChild attaches its compilation to the parent without firing child done.
    const owner = parent
      ? { root: compiler, parentCompilation: parent, hooks: { done: { tap() {} } } }
      : compiler;
    const compilation = { compiler: owner, children: [] } as unknown as Compilation;
    parent?.children.push(compilation);
    return { _compilation: compilation, resourcePath: "/src/App.vue" };
  }
  return { resource, done, failed };
}

void test("parent completion releases nested style entries even when only children use the loader", () => {
  const cache = createStyleCache<string>();
  const { resource, done } = build();
  const parent = resource();
  const child = resource(parent._compilation);
  const nested = resource(child._compilation);
  cache.set(child, "input", "child");
  cache.set(nested, "input", "nested");
  assert.equal(cache.get(child, "input"), "child");
  assert.equal(cache.get(nested, "input"), "nested");
  for (const release of done) release({ compilation: parent._compilation });
  assert.equal(cache.get(child, "input"), undefined);
  assert.equal(cache.get(nested, "input"), undefined);
});

void test("fatal failure releases only that compiler's style entries and still allows rebuilds", () => {
  const cache = createStyleCache<string>();
  const { resource, done, failed } = build();
  const parent = resource();
  const child = resource(parent._compilation);
  const sibling = build().resource();
  for (const item of [parent, child, sibling]) cache.set(item, "input", "styles");
  for (const release of failed) release(new Error("afterCompile failed"));
  assert.equal(cache.get(parent, "input"), undefined);
  assert.equal(cache.get(child, "input"), undefined);
  assert.equal(cache.get(sibling, "input"), "styles");

  const rebuild = resource();
  cache.set(rebuild, "input", "updated");
  assert.equal(cache.get(rebuild, "input"), "updated");
  assert.equal(done.length, 1);
  assert.equal(failed.length, 1);
  done[0]({ compilation: rebuild._compilation });
  assert.equal(cache.get(rebuild, "input"), undefined);
});
