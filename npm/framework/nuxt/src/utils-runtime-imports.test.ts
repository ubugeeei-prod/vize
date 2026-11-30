import assert from "node:assert/strict";
import test from "node:test";

import { preserveExplicitVueImportsFromNuxtAutoImports } from "./utils.ts";

const runtime = "vue/dist/vue.runtime.esm-bundler.js";
const original = `import { renderSlot as _renderSlot, openBlock as _openBlock, createElementBlock as _createElementBlock } from "${runtime}"\nimport { computed, onMounted, useAttrs } from '${runtime}'\nimport { useNuxtApp } from '#imports'\n`;

void test("#14148 keeps compiler helpers and authored runtime imports intact", () => {
  assert.equal(preserveExplicitVueImportsFromNuxtAutoImports(original, original), original);
});

void test("#14148 restores moved helpers to their explicit Vue runtime source", () => {
  const injected = `import { renderSlot as _renderSlot, openBlock as _openBlock, computed, useNuxtApp } from '#imports';\nimport { createElementBlock as _createElementBlock, onMounted, useAttrs } from '${runtime}';\n`;
  const actual = preserveExplicitVueImportsFromNuxtAutoImports(original, injected);
  assert.match(
    actual,
    /import \{ renderSlot as _renderSlot, openBlock as _openBlock, computed \} from "vue\/dist\/vue.runtime.esm-bundler.js";/,
  );
  assert.match(actual, /import \{ useNuxtApp \} from '#imports';/);
  assert.match(
    actual,
    /import \{ createElementBlock as _createElementBlock, onMounted, useAttrs \} from 'vue\/dist\/vue.runtime.esm-bundler.js';/,
  );
});

void test("restoration never consumes a preceding import from another package", () => {
  const before = `import { unrelated } from 'other-package';\nimport { computed } from 'vue';\n`;
  const injected = `import { unrelated } from 'other-package';\nimport { computed, useNuxtApp } from '#imports';\n`;
  assert.equal(
    preserveExplicitVueImportsFromNuxtAutoImports(before, injected),
    `import { computed } from "vue";\nimport { unrelated } from 'other-package';\nimport { useNuxtApp } from '#imports';\n`,
  );
});

void test("#14148 preserving authored imports leaves compiler runtime imports untouched", () => {
  const source = `<script setup lang="ts">\nimport { computed, onMounted, useAttrs } from "vue";\nimport { useNuxtApp } from "#imports";\n</script>`;
  assert.equal(preserveExplicitVueImportsFromNuxtAutoImports(source, original), original);
});
