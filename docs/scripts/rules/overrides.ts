import type { CodeExample, RuleExample, RuleExampleOptions } from "./types.ts";
import { runtimeOverrides } from "./runtime-overrides.ts";
import { verifiedOverrides } from "./verified-examples.ts";
import { scopedOverrides } from "./scoped-examples.ts";
import { catalogueAdditionExamples } from "./catalogue-addition-examples.ts";
import { consistentTypeImportsNotes } from "./consistent-type-imports-notes.ts";

const vue = (source: string): CodeExample => ({ language: "vue", source });
const template = (source: string) => vue(`<template>\n${source}\n</template>`);
const script = (source: string, setup = true) =>
  vue(`<script${setup ? " setup" : ""} lang="ts">\n${source}\n</script>`);
const pair = (
  bad: CodeExample,
  good: CodeExample,
  evidence: string,
  extra: RuleExampleOptions = {},
): RuleExample => ({ bad, good, evidence, ...extra });

export const overrides: Record<string, RuleExample> = {
  "ecosystem/tailwind-no-conflicting-classes": pair(
    template('  <div class="p-2 text-sm p-4">Tailwind</div>'),
    template('  <div class="p-4 text-sm">Tailwind</div>'),
    "crates/vize/tests/lint_execution_config_cli/tailwind_standalone_helpers.rs",
    {
      note: "The same opt-in rule checks configured helper calls in standalone JavaScript and TypeScript. With `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` reports the authored `p-4`. Run `vize lint App.vue badge.ts` with the project's Tailwind v4 installed. Calls to other names, independent arguments and conditional branches stay separate; escaped strings and interpolation fragments are skipped. Options alone do not enable the rule, and no automatic edits are made.",
      noteJa:
        "同じ opt-in ルールで、単独の JavaScript / TypeScript 内の設定済み helper も検査します。`linter.tailwind: { entry: './app.css', callees: ['cn'] }` を設定すると、`export const badge = cn('p-2 p-4')` の元ソースの `p-4` に診断が付きます。プロジェクトに Tailwind v4 をインストールし、`vize lint App.vue badge.ts` を実行してください。別名の呼び出しや独立した引数・条件分岐は混ぜず、エスケープされた文字列や補間途中のクラスは検査しません。オプションだけではルールは有効にならず、自動修正も行いません。",
    },
  ),
  "ecosystem/tailwind-no-restricted-classes": pair(
    template(`  <div class="text-red-500" />
  <div :class="active ? 'text-red-500' : 'text-current'" />`),
    template(`  <div class="text-current" />
  <div :class="active ? 'text-current' : 'text-current'" />`),
    "crates/vize/tests/lint_execution_config_cli/tailwind_restrictions.rs",
    {
      ruleOptions: { restrict: [{ pattern: "^text-red-500$", message: "Use a semantic color." }] },
      tailwind: { callees: ["cn"] },
      scope: {
        en: "Vue SFC templates and configured helper calls in standalone JavaScript/TypeScript modules",
        ja: "Vue SFC のテンプレートと、単独の JavaScript/TypeScript モジュール内で設定したヘルパー呼び出し",
      },
      scopeNote: {
        en: "`linter.tailwind.callees` selects helpers such as `cn`. Unconfigured calls and allowed classes are ignored. No Tailwind CSS entry is required, and the rule offers no automatic fix.",
        ja: "`linter.tailwind.callees` で `cn` などのヘルパーを指定します。未設定の呼び出しと許可されたクラスは報告しません。Tailwind CSS のエントリーは不要で、自動修正は提供しません。",
      },
      note: "Run the generated task: `vp run lint`, or `vp run vize:lint` when `package.json` already has a `lint` script. If that name is already a `package.json` script or a `run.tasks` entry, choose an unused name with `options.tasks` in the second `defineConfig` argument, for example `{ tasks: { lint: 'vize-lint' } }`, then run `vp run vize-lint`.",
      noteJa:
        "生成タスクを `vp run lint` で実行します。`package.json` に `lint` スクリプトが既にある場合は `vp run vize:lint` を実行します。その名前が `package.json` のスクリプトや `run.tasks` のエントリで既に使われている場合は、`defineConfig` の第 2 引数の `options.tasks` で未使用の名前を選びます。例えば `{ tasks: { lint: 'vize-lint' } }` を渡し、`vp run vize-lint` を実行します。",
      runNote: true,
    },
  ),
  ...catalogueAdditionExamples,
  ...scopedOverrides,
  ...verifiedOverrides,
  "css/prefer-nested-selectors": pair(
    vue("<style scoped>\n.card .title { color: red; }\n</style>"),
    vue("<style scoped>\n.card { .title { color: red; } }\n</style>"),
    "crates/vize_patina/src/rules/css/prefer_nested_selectors.rs",
  ),
  "vue/no-invalid-html-attribute": pair(
    template('<a href="/guide" rel="stylesheet">Guide</a>'),
    template('<a href="/guide" rel="help">Guide</a>'),
    "crates/vize_patina/src/rules/vue/no_invalid_html_attribute.rs",
  ),
  "vue/no-deprecated-inline-template": pair(
    template("<Card inline-template><p>Details</p></Card>"),
    template("<Card><p>Details</p></Card>"),
    "crates/vize_patina/src/rules/vue/no_deprecated_inline_template.rs",
  ),
  "vue/no-static-inline-styles": pair(
    template('<p style="color: red">Notice</p>'),
    vue(
      '<template><p class="notice">Notice</p></template>\n<style scoped>.notice { color: red; }</style>',
    ),
    "crates/vize_patina/src/rules/vue/no_static_inline_styles.rs",
  ),
  "vue/no-undefined-refs": pair(
    vue('<script setup>const message = "Hello";</script>\n<template>{{ missing }}</template>'),
    vue('<script setup>const message = "Hello";</script>\n<template>{{ message }}</template>'),
    "crates/vize_patina/src/rules/vue/no_undefined_refs.rs",
    {
      ruleOptions: { globals: ["formatCount"] },
      note: "`globals` lists names a build step defines for every template, such as `unplugin-auto-import` imports. In a Nuxt project, `vize lint` reads the auto-imports from the generated `.nuxt/types/imports.d.ts` and adds them, so they need no entry; until `nuxi prepare` has generated that file, the rule is skipped with a notice. Names are exact. Options do not enable the rule. Later layers replace the list; an empty list clears inherited names.",
      noteJa:
        "`globals` には、`unplugin-auto-import` の自動インポートなど、ビルド時にすべてのテンプレートで使えるようになる名前を指定します。Nuxt プロジェクトでは、生成済みの `.nuxt/types/imports.d.ts` から自動インポートの名前を `vize lint` が読み取って加えるため、指定は不要です。`nuxi prepare` がこのファイルを生成するまでは、通知を表示してこのルールを省略します。名前は完全一致で照合します。オプションだけではルールは有効になりません。後の設定は一覧全体を置き換え、空の一覧は継承した名前を消します。",
    },
  ),
  "vue/no-use-v-else-with-v-for": pair(
    template(
      '<p v-if="ready">Ready</p>\n<p v-else v-for="item in items" :key="item.id">{{ item.name }}</p>',
    ),
    template(
      '<p v-if="ready">Ready</p>\n<template v-else><p v-for="item in items" :key="item.id">{{ item.name }}</p></template>',
    ),
    "crates/vize_patina/src/rules/vue/no_use_v_else_with_v_for.rs",
  ),
  "vue/no-multiple-template-root": pair(
    template("<p>First</p>\n<p>Second</p>"),
    template("<section><p>First</p><p>Second</p></section>"),
    "crates/vize_patina/src/rules/vue/no_multiple_template_root.rs",
    {
      note: "Enable only for a single-root contract. Vue 3 normally supports fragments.",
      noteJa: "単一ルートを要求する場合に有効にします。通常の Vue 3 は複数ルートを許可します。",
    },
  ),
  "script/return-in-computed-property": pair(
    script('import { computed } from "vue";\nconst total = computed(() => { 1 + 2; });'),
    script('import { computed } from "vue";\nconst total = computed(() => { return 1 + 2; });'),
    "crates/vize_patina/src/rules/script/return_in_computed_property.rs",
  ),
  "script/no-ref-as-operand": pair(
    script('import { ref } from "vue";\nconst count = ref(0);\nconst next = count + 1;'),
    script('import { ref } from "vue";\nconst count = ref(0);\nconst next = count.value + 1;'),
    "crates/vize_patina/src/rules/script/no_ref_as_operand.rs",
  ),
  "script/no-reserved-keys": pair(
    script('export default { data() { return { $el: "custom" }; } };', false),
    script('export default { data() { return { elementLabel: "custom" }; } };', false),
    "crates/vize_patina/src/rules/script/no_reserved_keys.rs",
  ),
  "script/no-use-computed-property-like-method": pair(
    script(
      "export default { computed: { total() { return 3; } }, methods: { log() { console.log(this.total()); } } };",
      false,
    ),
    script(
      "export default { computed: { total() { return 3; } }, methods: { log() { console.log(this.total); } } };",
      false,
    ),
    "crates/vize_patina/src/rules/script/no_use_computed_property_like_method.rs",
  ),
  "nuxt/no-page-meta-runtime-values": pair(
    script("definePageMeta({ title: useRoute() });"),
    script("definePageMeta({ validate: () => Boolean(useRoute().params.id) });"),
    "crates/vize_patina/src/rules/script/no_page_meta_runtime_values.rs",
  ),
  "script/no-potential-component-option-typo": pair(
    script("export default { method: { save() {} } };", false),
    script("export default { methods: { save() {} } };", false),
    "crates/vize_patina/src/rules/script/no_potential_component_option_typo.rs",
  ),
  "script/no-deprecated-destroyed-lifecycle": pair(
    script("export default { beforeDestroy() { clearTimeout(this.timer); } };", false),
    script("export default { beforeUnmount() { clearTimeout(this.timer); } };", false),
    "crates/vize_patina/src/rules/script/no_deprecated_destroyed_lifecycle.rs",
  ),
  "script/no-unstable-nested-components": pair(
    script(
      'import { defineComponent } from "vue";\nexport default { setup() { const Child = defineComponent({ render() { return null; } }); return { Child }; } };',
      false,
    ),
    script(
      'import { defineComponent } from "vue";\nconst Child = defineComponent({ render() { return null; } });\nexport default { setup() { return { Child }; } };',
      false,
    ),
    "crates/vize_patina/src/rules/script/no_unstable_nested_components.rs",
  ),
  "script/no-export-in-script-setup": pair(
    script("export const count = 1;"),
    script("const count = 1;"),
    "crates/vize_patina/src/rules/script/no_export_in_script_setup.rs",
  ),
  "script/consistent-props-emits-key-quotes": pair(
    script('const emit = defineEmits<{\n  "update:modelValue": [value: string]\n  close: []\n}>()'),
    script(
      'const emit = defineEmits<{\n  "update:modelValue": [value: string]\n  "close": []\n}>()\nconst props = defineProps({\n  "aria-label": String,\n  "disabled": Boolean,\n})',
    ),
    "crates/vize_patina/src/rules/script/props_emits/consistent_key_quotes.rs",
    {
      note: '## Formatter compatibility\n\nThis lint rule owns declaration-specific quoting. Configure Prettier, Oxfmt, and the Vize formatter with `quoteProps: "preserve"` so formatting does not remove quotes required by the rule.',
      noteJa:
        '## Formatter との併用\n\nこの lint ルールが宣言単位の引用符を管理します。ルールが必要とする引用符を整形時に削除しないよう、Prettier・Oxfmt・Vize formatter の `quoteProps` を `"preserve"` に設定してください。',
    },
  ),
  "script/consistent-type-imports": pair(
    vue(
      '<script setup lang="ts">\nimport { Bar } from "./Foo";\nimport { Foo } from "./Foo";\n\ndefineProps<{ item: Foo }>();\n</script>\n\n<template>\n  <p>{{ Bar.label }} {{ item.label }}</p>\n</template>',
    ),
    vue(
      '<script setup lang="ts">\nimport { Bar } from "./Foo";\nimport type { Foo } from "./Foo";\n\ndefineProps<{ item: Foo }>();\n</script>\n\n<template>\n  <p>{{ Bar.label }} {{ item.label }}</p>\n</template>',
    ),
    "crates/vize_patina/src/rules/script/consistent_type_imports.rs",
    consistentTypeImportsNotes,
  ),
  "nuxt/nuxt-config-keys-order": pair(
    script("export default defineNuxtConfig({ ssr: true, modules: [] });", false),
    script("export default defineNuxtConfig({ modules: [], ssr: true });", false),
    "crates/vize_patina/src/rules/script/nuxt_config_keys_order/tests.rs",
    { filename: "nuxt.config.ts", standaloneScript: true },
  ),
  "nuxt/prefer-import-meta": pair(
    script('if (process.client) console.log("browser");'),
    script('if (import.meta.client) console.log("browser");'),
    "crates/vize_patina/src/rules/script/prefer_import_meta.rs",
  ),
  "nuxt/no-nuxt-config-test-key": pair(
    script("export default defineNuxtConfig({ test: true });", false),
    script("export default defineNuxtConfig({});", false),
    "crates/vize_patina/src/rules/script/no_nuxt_config_test_key.rs",
    { filename: "nuxt.config.ts", standaloneScript: true },
  ),
  "script/require-explicit-emits": pair(
    script('const emit = defineEmits([]);\nemit("save");'),
    script('const emit = defineEmits(["save"]);\nemit("save");'),
    "crates/vize_patina/src/rules/script/props_emits/require_explicit_emits.rs",
  ),
  "script/prefer-define-emits-binding": pair(
    vue(
      '<script setup lang="ts">\nconst emit = defineEmits<{ save: [id: number] }>();\n</script>\n<template><button @click="$emit(\'save\', 1)">Save</button></template>',
    ),
    vue(
      '<script setup lang="ts">\nconst emit = defineEmits<{ save: [id: number] }>();\n</script>\n<template><button @click="emit(\'save\', 1)">Save</button></template>',
    ),
    "crates/vize_patina/src/rules/script/props_emits/prefer_define_emits_binding.rs",
  ),
  "script/no-required-prop-with-default": pair(
    script(
      'export default { props: { title: { type: String, required: true, default: "Untitled" } } };',
      false,
    ),
    script('export default { props: { title: { type: String, default: "Untitled" } } };', false),
    "crates/vize_patina/src/rules/script/props_emits/no_required_prop_with_default.rs",
  ),
  "vue/no-unused-script-vars": pair(
    vue("<script setup>\nconst unused = 1;\n</script>\n<template><p>Welcome</p></template>"),
    vue("<script setup>\nconst unused = 1;\n</script>\n<template><p>{{ unused }}</p></template>"),
    "crates/vize_patina/src/rules/opinionated/vue/script_unused/no_unused_script_vars.rs",
    { ruleOptions: { varsIgnorePattern: "^_", argsIgnorePattern: "^_" } },
  ),
  "vue/no-unused-setup-bindings": pair(
    vue('<script setup>const message = "Hello";</script>\n<template><p>Welcome</p></template>'),
    vue(
      '<script setup>const message = "Hello";</script>\n<template><p>{{ message }}</p></template>',
    ),
    "crates/vize_patina/src/rules/facts/unused_setup_bindings.rs",
  ),
  "vue/prefer-const": pair(
    vue('<script setup>\nlet label = "Hello";\n</script>\n<template><p>{{ label }}</p></template>'),
    vue(
      '<script setup>\nconst label = "Hello";\n</script>\n<template><p>{{ label }}</p></template>',
    ),
    "crates/vize_patina/src/rules/opinionated/vue/script_unused/prefer_const.rs",
  ),
  ...runtimeOverrides,
};
