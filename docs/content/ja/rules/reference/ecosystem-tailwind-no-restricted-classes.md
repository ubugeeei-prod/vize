---
title: "ecosystem/tailwind-no-restricted-classes"
description: "設定したパターンに一致する Tailwind CSS クラスを禁止する。"
---

# `ecosystem/tailwind-no-restricted-classes`

設定したパターンに一致する Tailwind CSS クラスを禁止する。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | なし | [ルールのオプション](../options.md) |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

既存の `lint` スクリプトがある場合は、`vp run lint` の代わりに `vp run vize:lint` を実行します。

## 悪い例

text-red-500 は禁止パターンに一致します。

```vue annotate="remove:2"
<template>
  <div class="flex text-red-500">Notice</div>
</template>
```

## 良い例

text-current は許可されています。

```vue annotate="add:2"
<template>
  <div class="flex text-current">Notice</div>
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
            "pattern": "^text-red-500$"
          }
        ]
      }
    }
  },
});
```

設定したら `vp run lint` を実行します。

## 関連ページ

- [エコシステムと Nuxt のルール](../ecosystem.md)
- [ルールのオプション](../options.md)
- [全ルール](../all.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
