import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { MappedModule } from "../shared/source-map.ts";
import { rebaseScriptImports } from "./script-imports.ts";

void test("external scripts keep relative module references separate from matching literals", () => {
  const source = new MappedModule(
    `<!-- 🚀 --><script lang="ts">
import type { Item } from "./types";
export { a, b } from "./named";
export * from "../common";
import "./side-effect";
const lazy = () => import("./lazy?query");
const text = "./named";
const untouched = import(packageName);
import { ref } from "vue";
</script>`,
    null,
  );
  const owner = path.resolve("src/App.vue");
  rebaseScriptImports(source, path.resolve("src/blocks/file.ts"), owner);
  assert.equal(
    source.code,
    `<!-- 🚀 --><script lang="ts">
import type { Item } from "./blocks/types";
export { a, b } from "./blocks/named";
export * from "./common";
import "./blocks/side-effect";
const lazy = () => import("./blocks/lazy?query");
const text = "./named";
const untouched = import(packageName);
import { ref } from "vue";
</script>`,
  );
});
