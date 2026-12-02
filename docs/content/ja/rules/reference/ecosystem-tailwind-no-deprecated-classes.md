---
title: "ecosystem/tailwind-no-deprecated-classes"
description: "Tailwind v4 で置き換えられたクラス名を検出します。"
---

# `ecosystem/tailwind-no-deprecated-classes`

Tailwind v4 で置き換えられたクラス名を検出します。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | あり | なし |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

## 悪い例

flex-grow は Tailwind v4 で grow に置き換えられた古い名前です。

```vue annotate="remove:2"
<template>
  <div class="flex flex-grow">Tailwind</div>
</template>
```

## 良い例

同じ CSS を現在の名前の grow で書きます。

```vue annotate="add:2"
<template>
  <div class="flex grow">Tailwind</div>
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-deprecated-classes": "warn"
    },
    "tailwind": {
      "entry": "./src/app.css"
    }
  },
});
```

設定したら `vp run lint` を実行します。

## 関連ページ

- [エコシステムと Nuxt のルール](../ecosystem.md)
- [全ルール](../all.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_deprecated_classes.rs)
