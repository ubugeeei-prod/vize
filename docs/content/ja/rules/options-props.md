---
title: Props のルールのオプション
---

<!-- Reviewed translation; source: rules/options-props.md -->

# Props のルールのオプション

## `vue/prop-name-casing`

`{ casing: "snake_case" }` を指定すると、コンポーネント自身が宣言する props 名を
snake_case に統一します。既定は `"camelCase"` です。実行時の配列・オブジェクト、
型リテラル、Options API の宣言を既存のルールで検査します。テンプレート側の属性名は
`vue/attribute-hyphenation` が検査します。

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/prop-name-casing": "error" },
    ruleOptions: { "vue/prop-name-casing": { casing: "snake_case" } },
  },
});
```

この設定で報告される例:

```vue
<script setup>
defineProps({ displayName: String });
</script>
```

この設定に沿った例:

```vue
<script setup>
defineProps({ display_name: String });
</script>
```

オプションだけではルールは有効になりません。後から一致する範囲別の設定は
オプション全体を置き換え、`{}` で既定の camelCase に戻します。不正な値と
未定義のフィールドは拒否します。upstream の `ignoreProps` は指定できません。

props の名前の変更は公開 API に影響するため、自動修正は行いません。診断の範囲は
ソースに書かれた宣言全体を指します。[eslint-plugin-vue](https://eslint.vuejs.org/rules/prop-name-casing.html)
からの移行では、`["error", "snake_case"]` を上記の `rules` と `ruleOptions` に分けて指定してください。

## `script/no-boolean-default`

既定の `"no-default"` は Boolean prop の明示的なデフォルト値をすべて報告します。
`"default-false"` を指定すると、`false` リテラルを許可します。他の値、識別子、関数、
TypeScript の型アサーションは報告対象です。Boolean 以外の prop と実行時の型コンストラクターの
配列は、従来の判定範囲を維持します。自動修正は行いません。

```js
export default {
  vue: {
    linter: {
      rules: { "script/no-boolean-default": "error" },
      ruleOptions: { "script/no-boolean-default": "default-false" },
    },
  },
};
```

Options API の props、実行時の `defineProps`、`withDefaults`、props の分割代入のデフォルト値に
同じ設定を適用します。解決したインポート型にも適用します。オプションだけを指定してもルールは
有効になりません。Oxlint では同じ設定文字列をルールの最初のオプションとして渡します。
