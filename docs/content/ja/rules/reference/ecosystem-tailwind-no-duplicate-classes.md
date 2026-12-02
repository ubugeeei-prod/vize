---
title: "ecosystem/tailwind-no-duplicate-classes"
description: "Tailwind CSS のクラスリストで重複したクラスを検出します。"
---

# `ecosystem/tailwind-no-duplicate-classes`

Tailwind CSS のクラスリストで重複したクラスを検出します。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | あり | なし |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

## 悪い例

cn() に渡したリストで flex クラスが重複しています。

```vue annotate="remove:2"
<template>
  <div :class="cn('flex p-2 flex', active && 'font-bold')">Tailwind</div>
</template>
```

## 良い例

リストの各クラスを 1 回だけ書きます。

```vue annotate="add:2"
<template>
  <div :class="cn('flex p-2', active && 'font-bold')">Tailwind</div>
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-duplicate-classes": "warn"
    }
  },
});
```

設定したら `vp run lint` を実行します。

## 関連ページ

- [エコシステムと Nuxt のルール](../ecosystem.md)
- [全ルール](../all.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_duplicate_classes.rs)
