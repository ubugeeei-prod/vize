import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { MappedModule } from "../shared/source-map.ts";
import { collectStyleBindings } from "./style-bindings.ts";

void test("style src strips the request suffix but preserves the resolved file path", async () => {
  const owner = path.resolve("app#preview", "Card.vue");
  const target = path.resolve("app#preview", "theme.css");
  const source = new MappedModule('<style src="#theme?variant=primary" />', null);
  const dependencies: string[] = [];
  await collectStyleBindings(
    {
      resourcePath: owner,
      getResolve: () => (context: string, request: string) => {
        assert.equal(context, path.dirname(owner));
        assert.equal(request, "#theme");
        return Promise.resolve(target);
      },
      addDependency: (file: string) => dependencies.push(file),
      fs: {
        readFile(file: string, callback: (error: null, content: string) => void) {
          assert.equal(file, target);
          callback(null, ".card { color: v-bind(accent); }");
        },
      },
    } as never,
    source,
    true,
  );
  assert.deepEqual(dependencies, [target]);
  assert.match(source.code, /v-bind\(accent\)/);
});
