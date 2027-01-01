import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./service-harness.js";

void test("readonly union handler reads navigate and rename with the setup binding", () => {
  const source = `<script setup lang="ts">
import { readonly } from 'vue'
const plain = readonly({ kind: 'a', a: 1 } as {kind:'a';a:number} | {kind:'b';b:number})
</script>
<template>
  <button @click="plain = { kind: 'b', b: 1 }; plain.b.toFixed()" />
  <button @click="() => { const plain = 1; plain.toFixed() }" />
</template>`;
  const f = fixture("readonly-handler", { "App.vue": source });
  const file = f.path("App.vue");
  const ls = f.languageService;
  const setup = source.indexOf("plain");
  const write = source.indexOf("plain =", source.indexOf("<button"));
  const read = source.indexOf("plain.b");
  const span = (start) => ({ start, length: "plain".length });
  try {
    for (const position of [setup, read]) {
      const rename = ls.findRenameLocations(file, position, false, false, true);
      assert.deepEqual(
        rename.map((r) => r.textSpan).sort((a, b) => a.start - b.start),
        [setup, write, read].map(span),
      );
    }
    const definitions = ls.getDefinitionAtPosition(file, read);
    assert.deepEqual(
      definitions.map((d) => d.textSpan),
      [span(setup)],
    );
  } finally {
    ls.dispose();
  }
});
