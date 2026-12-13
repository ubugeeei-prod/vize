---
title: "ecosystem/tailwind-no-restricted-classes"
description: "プロジェクトで禁止したクラス名やパターンを検出します。"
---

# `ecosystem/tailwind-no-restricted-classes`

プロジェクトで禁止したクラス名やパターンを検出します。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | なし | [ルールのオプション](../options.md) |

適用範囲：Vue SFC のテンプレート。

## 悪い例

2 つの text-red-500 がプロジェクトで禁止したクラスのパターンに一致します。

```vue annotate="remove:2,3"
<template>
  <div class="text-red-500" />
  <div :class="active ? 'text-red-500' : 'text-current'" />
</template>
```

## 良い例

同じプロジェクトのクラス設定で許可された text-current を使います。

```vue annotate="add:2,3"
<template>
  <div class="text-current" />
  <div :class="active ? 'text-current' : 'text-current'" />
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-restricted-classes": "warn"
    },
    "ruleOptions": {
      "ecosystem/tailwind-no-restricted-classes": {
        "restrict": [
          {
            "pattern": "^text-red-500$",
            "message": "Use a semantic color."
          }
        ]
      }
    }
  },
});
```

`package.json` に既存の `lint` スクリプトがある場合は、`vp run vize:lint` で生成された Vize タスクを実行します。`lint` と `vize:lint` の両方がある場合は、`defineConfig` の第 2 引数に `{ tasks: { lint: 'vize-lint' } }` を渡して `options.tasks` で生成タスクの名前を変え、`vp run vize-lint` を実行します。どちらもない場合は `vp run lint` を実行します。

## 関連ページ

- [エコシステムと Nuxt のルール](../ecosystem.md)
- [ルールのオプション](../options.md)
- [全ルール](../all.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
