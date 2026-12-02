---
title: "ecosystem/tailwind-enforce-consistent-class-order"
description: "Tailwind CSS 自身の順序でクラスを並べます。"
---

# `ecosystem/tailwind-enforce-consistent-class-order`

Tailwind CSS 自身の順序でクラスを並べます。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | あり | なし |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

## 悪い例

text-sm、p-4、flex が Tailwind の順序になっていません。

```vue annotate="remove:2"
<template>
  <div class="text-sm p-4 flex">Tailwind</div>
</template>
```

## 良い例

flex、p-4、text-sm を Tailwind の順序で並べます。

```vue annotate="add:2"
<template>
  <div class="flex p-4 text-sm">Tailwind</div>
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-consistent-class-order": "warn"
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
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_class_order.rs)
