---
title: "ecosystem/tailwind-enforce-canonical-classes"
description: "Tailwind CSS が正規の書き方とするクラスを使います。"
---

# `ecosystem/tailwind-enforce-canonical-classes`

Tailwind CSS が正規の書き方とするクラスを使います。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | あり | なし |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

## 悪い例

p-[16px] はテーマにある値を任意の値として書いています。

```vue annotate="remove:2"
<template>
  <div class="flex p-[16px]">Tailwind</div>
</template>
```

## 良い例

同じ padding を Tailwind の書き方の p-4 で書きます。

```vue annotate="add:2"
<template>
  <div class="flex p-4">Tailwind</div>
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-canonical-classes": "warn"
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
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_canonical_classes.rs)
