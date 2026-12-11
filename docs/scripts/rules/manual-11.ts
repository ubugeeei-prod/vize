import type { JsonValue, RuleExample } from "./types.ts";

const template = (bad: string, good: string, ruleOptions?: JsonValue): RuleExample => ({
  bad: { language: "vue", source: `<template>\n${bad}\n</template>` },
  good: { language: "vue", source: `<template>\n${good}\n</template>` },
  evidence: "crates/vize_patina/src/rules/vue/compatibility_template.rs",
  ruleOptions,
});

const sfc = (bad: string, good: string, ruleOptions?: JsonValue): RuleExample => ({
  bad: { language: "vue", source: bad },
  good: { language: "vue", source: good },
  evidence: "crates/vize_patina/src/rules/vue/compatibility_sfc.rs",
  ruleOptions,
});

export const manual11: Record<string, RuleExample> = {
  "vue/camelcase": template(
    "  <p>{{ { user_name: value } }}</p>",
    "  <p>{{ { userName: value } }}</p>",
  ),
  "vue/dot-notation": template('  <p>{{ user["name"] }}</p>', "  <p>{{ user.name }}</p>"),
  "vue/eqeqeq": template("  <p>{{ value == null }}</p>", "  <p>{{ value === null }}</p>"),
  "vue/no-console": template(
    '  <button @click="console.log(value)">Save</button>',
    '  <button @click="logValue">Save</button>',
  ),
  "vue/no-constant-condition": template(
    "  <p>{{ true ? primary : fallback }}</p>",
    "  <p>{{ ready ? primary : fallback }}</p>",
  ),
  "vue/no-empty-pattern": template(
    "  <p>{{ items.map(({}) => 1) }}</p>",
    "  <p>{{ items.map(({ id }) => id) }}</p>",
  ),
  "vue/no-implicit-coercion": template("  <p>{{ !!value }}</p>", "  <p>{{ Boolean(value) }}</p>"),
  "vue/no-irregular-whitespace": template(
    "  <p>{{ value + other }}</p>",
    "  <p>{{ value + other }}</p>",
  ),
  "vue/no-loss-of-precision": template(
    "  <p>{{ 9007199254740993 }}</p>",
    "  <p>{{ preciseValue }}</p>",
  ),
  "vue/no-negated-condition": template(
    "  <p>{{ !ready ? fallback : primary }}</p>",
    "  <p>{{ ready ? primary : fallback }}</p>",
  ),
  "vue/no-sparse-arrays": template("  <p>{{ [1,, 3] }}</p>", "  <p>{{ [1, 2, 3] }}</p>"),
  "vue/no-useless-concat": template(
    '  <p>{{ "hello" + " world" }}</p>',
    '  <p>{{ "hello world" }}</p>',
  ),
  "vue/object-shorthand": template(
    '  <Widget :options="{ value: value }" />',
    '  <Widget :options="{ value }" />',
  ),
  "vue/prefer-template": template(
    '  <p>{{ "Hello " + name }}</p>',
    "  <p>{{ `Hello ${name}` }}</p>",
  ),
  "vue/quote-props": template(
    "  <Widget :options='{ \"name\": value }' />",
    '  <Widget :options="{ name: value }" />',
    "as-needed",
  ),
  "vue/no-restricted-syntax": {
    ...template("  <p>{{ format(value) }}</p>", "  <p>{{ formattedValue }}</p>", {
      selectors: ["CallExpression"],
    }),
    eslintDifference: {
      en: "The option value may be the ESLint array of selector strings and `{ selector, message }` objects, or `{ selectors: [...] }`. Selectors are a subset of esquery, listed under [rule options](../options.md#vue-no-restricted-syntax-selectors). A selector outside that subset fails configuration. `:nth-child(an+b)` formulas, relative `:has(> …)` selectors, `[attr=type(...)]`, and the `:exit` suffix are outside the subset.",
    },
  },
  "vue/no-literals-in-template": template(
    '  <Widget :options="{ eager: true }" />',
    '  <Widget :options="options" />',
  ),
  "vue/no-restricted-v-bind": template(
    '  <input :v-focus="enabled" />',
    '  <input v-focus="enabled" />',
  ),
  "vue/prefer-v-model": template(
    '  <TextField :model-value="value" @update:model-value="value = $event" />',
    '  <TextField v-model="value" />',
  ),
  "vue/v-if-else-key": template(
    '  <section><Panel v-if="ready" /><Panel v-else /></section>',
    '  <section><Panel v-if="ready" key="ready" /><Panel v-else key="fallback" /></section>',
  ),
  "vue/enforce-style-attribute": sfc(
    "<template><div /></template>\n<style module>.card { color: red }</style>",
    "<template><div /></template>\n<style scoped>.card { color: red }</style>",
    { allow: ["scoped"] },
  ),
  "vue/next-tick-style": {
    ...sfc(
      '<script setup>\nimport { nextTick } from "vue"\nnextTick(() => focusInput())\n</script>\n<template />',
      '<script setup>\nimport { nextTick } from "vue"\nawait nextTick()\nfocusInput()\n</script>\n<template />',
      "promise",
    ),
    note: 'The default "promise" style requires calling `nextTick` without arguments and awaiting the Promise it returns or following it with `.then`. As in eslint-plugin-vue, "callback" requires exactly one argument instead: `nextTick(() => focusInput())` passes, while a call whose Promise is awaited or followed by `.then`, such as `await nextTick(focusInput)` or `nextTick(focusInput).then(done)`, is reported even with one argument. The rule counts arguments and does not check that the argument is a function. Neither style has an automatic fix. Options do not enable the rule.',
    noteJa:
      '既定の "promise" は、`nextTick` を引数なしで呼び、返る Promise を await するか `.then` でつなぐことを要求します。eslint-plugin-vue と同じく、"callback" は引数をちょうど 1 つ渡すことを要求します。`nextTick(() => focusInput())` は報告されません。`await nextTick(focusInput)` や `nextTick(focusInput).then(done)` のように Promise を await するか `.then` でつなぐ呼び出しは、引数が 1 つでも報告されます。ルールは引数の数だけを数え、引数が関数かどうかは検査しません。どちらのスタイルにも自動修正はありません。オプションだけではルールは有効になりません。',
    eslintDifference: {
      en: 'Vize reports more. It checks every script block, including `<script setup>` and calls outside a component definition, and `nextTick` on a namespace import of `vue`; eslint-plugin-vue checks only calls inside a component options object. It also reports calls that reach the import at run time and that the scope analysis of eslint-plugin-vue hides: a parameter default or a `switch` discriminant when the body declares the same name, a name shared only with a type alias, an interface or a type parameter, and `import { "nextTick" as tick }`. It also sees through TypeScript wrappers around the callee, such as `(nextTick as any)(cb)`, and reports `nextTick()[then](done)`, where `then` is a variable. Vize reports less in three cases: a computed callee such as `this[$nextTick](cb)` or `Vue[nextTick](cb)`, a type-only import, and a Promise that is awaited or chained through an optional call, a TypeScript wrapper or `["then"]`, such as `await nextTick?.()` or `(nextTick() as Promise<void>).then(done)`. eslint-plugin-vue fixes the "promise" style automatically; Vize reports without a fix.',
      ja: 'Vize のほうが多く報告します。`<script setup>` やコンポーネント定義の外にある呼び出しを含め、すべての script ブロックを検査し、`vue` の名前空間インポートに対する `nextTick` も対象にします。eslint-plugin-vue はコンポーネントのオプションオブジェクト内の呼び出しだけを検査します。また、実行時にはインポートを呼び出すのに eslint-plugin-vue のスコープ解析では隠れる呼び出しも報告します。関数本体や `switch` ブロックが同じ名前を宣言している場合の引数の既定値と `switch` の判別式、型エイリアス・インターフェース・型パラメーターとだけ名前が重なる場合、`import { "nextTick" as tick }` です。さらに `(nextTick as any)(cb)` のように呼び出し先を包む TypeScript の式も透過して扱い、`then` が変数である `nextTick()[then](done)` も報告します。逆に、`this[$nextTick](cb)` や `Vue[nextTick](cb)` のような計算されたメンバーの呼び出し、型のみのインポート、そして `await nextTick?.()` や `(nextTick() as Promise<void>).then(done)` のように、オプショナル呼び出し・TypeScript の式・`["then"]` を通して await または `.then` される Promise は Vize では報告しません。eslint-plugin-vue は "promise" スタイルを自動修正しますが、Vize は修正せずに報告します。',
      "zh-CN":
        'Vize 报告得更多。它检查所有 script 块，包括 `<script setup>` 和组件定义之外的调用，也会匹配 `vue` 命名空间导入上的 `nextTick`；eslint-plugin-vue 只检查组件选项对象内的调用。Vize 还会报告运行时确实调用了该导入、但被 eslint-plugin-vue 的作用域分析隐藏的调用：函数体或 `switch` 块声明了同名变量时的参数默认值和 `switch` 判别式，仅与类型别名、接口或类型参数同名的情况，以及 `import { "nextTick" as tick }`。Vize 还会穿过包裹被调用者的 TypeScript 表达式，例如 `(nextTick as any)(cb)`，并报告 `then` 为变量的 `nextTick()[then](done)`。Vize 在三种情况下报告得更少：`this[$nextTick](cb)` 或 `Vue[nextTick](cb)` 这样的计算成员调用，仅类型导入，以及经由可选调用、TypeScript 表达式或 `["then"]` 被 await 或 `.then` 的 Promise，例如 `await nextTick?.()` 或 `(nextTick() as Promise<void>).then(done)`。eslint-plugin-vue 会自动修复 "promise" 风格；Vize 只报告，不提供修复。',
      "pt-BR":
        'O Vize reporta mais. Ele verifica todos os blocos de script, inclusive `<script setup>` e chamadas fora de uma definição de componente, e também `nextTick` em um import de namespace de `vue`; o eslint-plugin-vue verifica apenas as chamadas dentro de um objeto de opções de componente. O Vize também reporta chamadas que chegam ao import em tempo de execução e que a análise de escopo do eslint-plugin-vue esconde: o valor padrão de um parâmetro ou o discriminante de um `switch` quando o corpo declara o mesmo nome, um nome compartilhado apenas com um alias de tipo, uma interface ou um parâmetro de tipo, e `import { "nextTick" as tick }`. Ele também enxerga através de wrappers TypeScript em volta do callee, como `(nextTick as any)(cb)`, e reporta `nextTick()[then](done)`, em que `then` é uma variável. O Vize reporta menos em três casos: um callee computado, como `this[$nextTick](cb)` ou `Vue[nextTick](cb)`, um import somente de tipo, e uma Promise aguardada ou encadeada por meio de uma chamada opcional, um wrapper TypeScript ou `["then"]`, como `await nextTick?.()` ou `(nextTick() as Promise<void>).then(done)`. O eslint-plugin-vue corrige automaticamente o estilo "promise"; o Vize reporta sem correção.',
      fr: "Vize signale davantage. Il vérifie tous les blocs script, y compris `<script setup>` et les appels hors d'une définition de composant, ainsi que `nextTick` sur un import d'espace de noms de `vue` ; eslint-plugin-vue ne vérifie que les appels situés dans un objet d'options de composant. Vize signale aussi les appels qui atteignent l'import à l'exécution et que l'analyse de portée d'eslint-plugin-vue masque : la valeur par défaut d'un paramètre ou le discriminant d'un `switch` lorsque le corps déclare le même nom, un nom partagé seulement avec un alias de type, une interface ou un paramètre de type, et `import { \"nextTick\" as tick }`. Il voit aussi à travers les enveloppes TypeScript autour de l'appelé, comme `(nextTick as any)(cb)`, et signale `nextTick()[then](done)`, où `then` est une variable. Vize signale moins dans trois cas : un appel par membre calculé, comme `this[$nextTick](cb)` ou `Vue[nextTick](cb)`, un import de type, et une Promise attendue ou chaînée à travers un appel optionnel, une enveloppe TypeScript ou `[\"then\"]`, comme `await nextTick?.()` ou `(nextTick() as Promise<void>).then(done)`. eslint-plugin-vue corrige automatiquement le style \"promise\" ; Vize signale sans corriger.",
    },
  },
  "vue/no-content-outside-block": sfc(
    "unexpected\n<template><div /></template>",
    "<template><div>expected</div></template>",
  ),
  "vue/no-define-model-default": sfc(
    '<script setup>\nconst model = defineModel({ default: "draft" })\n</script>\n<template />',
    '<script setup lang="ts">\nconst model = defineModel<string>()\n</script>\n<template />',
  ),
  "vue/no-props-shadow": sfc(
    '<script setup>\ndefineProps({ value: String })\nconst value = "local"\n</script>\n<template />',
    '<script setup>\ndefineProps({ value: String })\nconst localValue = "local"\n</script>\n<template />',
  ),
  "vue/no-shadow-native-events": sfc(
    "<script setup>\nconst emit = defineEmits(['click'])\n</script>\n<template />",
    "<script setup>\nconst emit = defineEmits(['activate'])\n</script>\n<template />",
  ),
  "vue/prefer-single-event-payload": sfc(
    '<script setup lang="ts">\nconst emit = defineEmits<{ move: [x: number, y: number] }>()\nemit("move", 1, 2)\n</script>\n<template />',
    '<script setup lang="ts">\nconst emit = defineEmits<{ move: [point: { x: number; y: number }] }>()\nemit("move", { x: 1, y: 2 })\n</script>\n<template />',
  ),
  "vue/require-macro-variable-name": sfc(
    "<script setup>\nconst p = defineProps({ value: String })\n</script>\n<template />",
    "<script setup>\nconst props = defineProps({ value: String })\n</script>\n<template />",
  ),
  "vue/sort-keys": sfc(
    "<script>\nexport default { methods: { zebra() {}, alpha() {} } }\n</script>\n<template />",
    "<script>\nexport default { methods: { alpha() {}, zebra() {} } }\n</script>\n<template />",
    { order: "asc", caseSensitive: true, natural: false },
  ),
  "vue/block-lang": sfc(
    '<script setup>\nconst label = "a";\n</script>\n<template>\n  <p>{{ label }}</p>\n</template>',
    '<script setup lang="ts">\nconst label = "a";\n</script>\n<template>\n  <p>{{ label }}</p>\n</template>',
    { script: { lang: "ts", allowNoLang: false } },
  ),
  "vue/require-default-export": sfc(
    '<script lang="ts">\nconst label = "a";\n</script>\n<template>\n  <p>label</p>\n</template>',
    '<script lang="ts">\nconst label = "a";\nexport default { name: "Label" };\n</script>\n<template>\n  <p>label</p>\n</template>',
  ),
  "max-lines": {
    bad: {
      language: "vue",
      source:
        '<script setup lang="ts">\nconst label = "a";\n</script>\n\n<template>\n  <ul>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n  </ul>\n</template>\n',
    },
    good: {
      language: "vue",
      source:
        '<script setup lang="ts">\nconst label = "a";\n</script>\n<template>\n  <p>{{ label }}</p>\n</template>\n',
    },
    evidence: "crates/vize_patina/src/rules/vue/max_lines.rs",
    ruleOptions: { max: 10 },
    eslintDifferenceHeading: { en: "Differences from ESLint" },
    eslintDifference: {
      en: "The count covers the whole file Vize lints, including `<template>` and `<style>`, so an SFC can be capped in one place. A trailing newline does not add a line. `skipComments` skips a line whose remaining text is only a `//` comment, a `/* */` comment, or an HTML comment, and it does not treat text inside a string as a comment. A comment that shares a line with code stays counted. ESLint takes those comment lines from the parser's comment list.",
    },
  },
  "vue/max-lines-per-block": {
    bad: {
      language: "vue",
      source:
        '<script setup lang="ts">\nconst label = "a";\n</script>\n\n<template>\n  <ul>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n    <li>{{ label }}</li>\n  </ul>\n</template>\n',
    },
    good: {
      language: "vue",
      source:
        '<script setup lang="ts">\nconst label = "a";\n</script>\n<template>\n  <p>{{ label }}</p>\n</template>\n',
    },
    evidence: "crates/vize_patina/src/rules/vue/max_lines_per_block.rs",
    ruleOptions: { template: 10 },
  },
  "vue/require-prop-comment": sfc(
    '<script setup lang="ts">\nconst { size } = defineProps<{ size: string }>();\n</script>\n<template>\n  <p>{{ size }}</p>\n</template>',
    '<script setup lang="ts">\nconst { size } = defineProps<{\n  /** The rendered size. */\n  size: string;\n}>();\n</script>\n<template>\n  <p>{{ size }}</p>\n</template>',
  ),
};
