---
title: "ecosystem/tailwind-no-conflicting-classes"
description: "同じクラスリストで互いに上書きし合う Tailwind CSS のクラスを検出します。"
---

# `ecosystem/tailwind-no-conflicting-classes`

同じクラスリストで互いに上書きし合う Tailwind CSS のクラスを検出します。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | なし | なし |

適用範囲：Vue SFC のテンプレートと、単独の JavaScript / TypeScript 内の設定済みクラス helper 呼び出し。プロジェクトの Tailwind v4 CSS エントリが必要です。

同じ opt-in ルールで、単独の JavaScript / TypeScript 内の設定済み helper も検査します。`linter.tailwind: { entry: './app.css', callees: ['cn'] }` を設定すると、`export const badge = cn('p-2 p-4')` の元ソースの `p-4` に診断が付きます。プロジェクトに Tailwind v4 をインストールし、`vize lint App.vue badge.ts` を実行してください。別名の呼び出しや独立した引数・条件分岐は混ぜず、エスケープされた文字列や補間途中のクラスは検査しません。オプションだけではルールは有効にならず、自動修正も行いません。

## 悪い例

後ろの p-4 が p-2 を上書きします。どちらも padding を設定するためです。

```vue annotate="remove:2"
<template>
  <div class="p-2 text-sm p-4">Tailwind</div>
</template>
```

## 良い例

padding のクラスを 1 つだけ残し、font-size のクラスと組み合わせます。

```vue annotate="add:2"
<template>
  <div class="p-4 text-sm">Tailwind</div>
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-conflicting-classes": "warn"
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
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_conflicting_classes.rs)
