---
title: "ecosystem/tailwind-enforce-consistent-line-wrapping"
description: "長い Tailwind CSS のクラスリストを一貫した方法で折り返します。"
---

# `ecosystem/tailwind-enforce-consistent-line-wrapping`

長い Tailwind CSS のクラスリストを一貫した方法で折り返します。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | あり | [ルールのオプション](../options.md) |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

## 悪い例

クラスリストのせいで行が 80 文字を超えています。

```vue annotate="remove:2"
<template>
  <div class="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">Card</div>
</template>
```

## 良い例

クラスを字下げした行に折り返し、80 文字以内に収めます。

```vue annotate="add:2,3,4,5"
<template>
  <div class="
    flex items-center justify-between gap-4 rounded-lg border border-slate-200
    bg-white p-4 shadow-sm
  ">Card</div>
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-consistent-line-wrapping": "warn"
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
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_line_wrapping.rs)
