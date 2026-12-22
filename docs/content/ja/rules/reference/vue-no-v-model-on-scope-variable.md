---
title: "vue/no-v-model-on-scope-variable"
description: "`v-for` や `v-slot` の変数を直接 v-model の対象にしている箇所を検出します。"
---

# `vue/no-v-model-on-scope-variable`

`v-for` や `v-slot` の変数を直接 v-model の対象にしている箇所を検出します。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `error` | なし | なし | なし |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

`v-model` の対象全体が `v-for` の変数かスロットの props である場合に報告する、個別に有効化するルールです。括弧や TypeScript の型アサーションで包んだ場合も対象です。Vue コンパイラも同じテンプレートを拒否します。`item.name` のようなメンバーは書き込めるため対象外です。自動修正はありません。

## 悪い例

`item` は生成されるループ関数の引数なので、代入しても `items` は更新されません。

```vue annotate="remove:1"
<template><input v-for="item in items" :key="item" v-model="item" /></template>
```

## 良い例

`items[index]` なら元のリストの要素に書き込みます。

```vue annotate="add:1"
<template><input v-for="(item, index) in items" :key="index" v-model="items[index]" /></template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/no-v-model-on-scope-variable": "error"
    }
  },
});
```

設定したら `vp run lint` を実行します。

## 関連ページ

- [Vue ルール](../vue.md)
- [全ルール](../all.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_v_model_on_scope_variable.rs)
