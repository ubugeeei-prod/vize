import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { clearCompilationCache, compileFile, compileLoaderFile } from "./compiler.ts";

const filename = path.resolve("src", "Component.vue");
const source = '<template><x-button><img src="./icon.png" /></x-button></template>';

void test("only loader misses with a compilation wait for a group", async () => {
  clearCompilationCache();
  const compilation = {};
  const first = compileLoaderFile(compilation, filename, source, {});
  assert.ok(first instanceof Promise);
  const result = await first;
  assert.equal(compileLoaderFile(compilation, filename, source, {}), result);
  assert.equal(compileFile(filename, source), result);
  clearCompilationCache();
  assert.deepEqual(compileLoaderFile(undefined, filename, source, {}), result);
});

void test("a single saved file bypasses the queue even when its directory also changed", () => {
  for (const files of [[filename], [filename, path.dirname(filename)]]) {
    clearCompilationCache();
    const compiler = { modifiedFiles: new Set(files) };
    const result = compileLoaderFile({ compiler }, filename, source, {});
    assert.ok(!(result instanceof Promise));
    assert.deepEqual(result.errors, []);
  }
});

void test("pending work keeps its own options and cannot refill a cleared cache", async () => {
  clearCompilationCache();
  const customElements = ["x-button"];
  const tags = { img: ["src"] };
  const options = { compilerOptions: { customElements }, transformAssetUrls: tags };
  const compilation = {};
  const first = compileLoaderFile(compilation, filename, source, options);
  customElements.length = 0;
  tags.img.length = 0;
  const second = compileLoaderFile(compilation, filename, source, options);
  clearCompilationCache();
  const [a, b] = await Promise.all([first, second]);
  assert.doesNotMatch(a.code, /resolveComponent\("x-button"\)/);
  assert.match(b.code, /resolveComponent\("x-button"\)/);
  assert.equal(a.templateAssetUrls.length, 1);
  assert.equal(b.templateAssetUrls.length, 0);
  const cold = compileFile(filename, source, options);
  assert.notEqual(b, cold);
  assert.deepEqual(b, cold);
});

void test("full groups drain independently of other compilations and later arrivals", async () => {
  const a = {};
  const b = {};
  const order: string[] = [];
  clearCompilationCache();
  const queue = async (compilation: object, id: string) => {
    await compileLoaderFile(compilation, id + ".vue", source, {});
    order.push(id);
  };
  const waiting = queue(b, "other");
  const group = Array.from({ length: 32 }, (_, i) => queue(a, String(i)));
  const tail = queue(a, "tail");
  await Promise.all(group);
  assert.deepEqual(
    order,
    group.map((_, i) => String(i)),
  );
  await Promise.all([waiting, tail]);
  assert.deepEqual(order.slice(-2), ["other", "tail"]);
});

void test("a throwing native call does not strand other requests", async () => {
  const compilation = {};
  const bad = compileLoaderFile(compilation, "bad.vue", source, {
    // @ts-expect-error invalid option from a JavaScript configuration
    compilerOptions: { templateSyntax: "invalid" },
  });
  const good = compileLoaderFile(compilation, "good.vue", source, {});
  assert.ok(bad instanceof Promise);
  await assert.rejects(bad, /templateSyntax/);
  assert.deepEqual((await good).errors, []);
});

void test("a queued result cannot replace a newer synchronous cache entry", async () => {
  clearCompilationCache();
  const older = compileLoaderFile({}, filename, source, {});
  const edit = "<template>updated</template>";
  const newer = compileFile(filename, edit);
  assert.notEqual((await older).code, newer.code);
  assert.equal(compileFile(filename, edit), newer);
  assert.notEqual(compileFile(filename, source), newer);
});

void test("only identical pending work in the same compilation shares one promise", async () => {
  clearCompilationCache();
  const compilation = {};
  const request = () => compileLoaderFile(compilation, filename, source, {});
  const first = request();
  const repeat = request();
  const other = compileLoaderFile({}, filename, source, {});
  const changed = compileLoaderFile(compilation, filename, "<template>edit</template>", {});
  const ssr = compileLoaderFile(compilation, filename, source, { ssr: true });
  clearCompilationCache();
  const fresh = request();
  const [a, b, c, d, e, f] = await Promise.all([first, repeat, other, changed, ssr, fresh]);
  assert.equal(first, repeat);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a.code, d.code);
  assert.notEqual(a.code, e.code);
  assert.notEqual(a, f);
  assert.equal(request(), f);
});

void test("an unsuccessful pending compile can be retried", async () => {
  clearCompilationCache();
  const compilation = {};
  const request = () => compileLoaderFile(compilation, filename, "<template><div></template>", {});
  const first = await request();
  assert.ok(first.errors.length > 0);
  assert.notEqual(await request(), first);
});
