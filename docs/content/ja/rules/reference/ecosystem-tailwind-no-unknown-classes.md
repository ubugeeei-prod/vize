---
title: "ecosystem/tailwind-no-unknown-classes"
description: "Tailwind CSS が生成しないクラスを検出します。"
---

# `ecosystem/tailwind-no-unknown-classes`

Tailwind CSS が生成しないクラスを検出します。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | なし | [ルールのオプション](../options.md) |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

## 悪い例

rounded-wer は Tailwind が CSS を生成しない書き間違いです。

```vue annotate="remove:2"
<template>
  <div class="flex rounded-wer">Tailwind</div>
</template>
```

## 良い例

rounded-lg は Tailwind のデザインシステムが生成するクラスです。

```vue annotate="add:2"
<template>
  <div class="flex rounded-lg">Tailwind</div>
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-unknown-classes": "warn"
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
- [ルールのオプション](../options.md)
- [全ルール](../all.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_unknown_classes.rs)
