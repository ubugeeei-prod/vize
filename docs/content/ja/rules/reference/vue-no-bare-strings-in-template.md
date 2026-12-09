---
title: "vue/no-bare-strings-in-template"
description: "テンプレートに直接書かれた、国際化の対象となるテキストを検出します。"
---

# `vue/no-bare-strings-in-template`

テンプレートに直接書かれた、国際化の対象となるテキストを検出します。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | なし | [ルールのオプション](../options.md) |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

allowlist を指定すると、eslint-plugin-vue の既定の記号一覧を置き換えます。各項目はリテラルな部分文字列または Rust の正規表現構文を使う `/pattern/flags` 形式で、残りのテキストを検査する前に除外します。コンパイルできないパターンはリテラルとして扱います。既定値を保つには allowlist を省略し、[] で既定値を消します。オプションだけではルールを有効にしません。eslint-plugin-vue と同じく、attributes は要素名または `/pattern/flags` を、その要素で検査する静的属性の一覧に対応付けます（kebab-case の要素は PascalCase の項目も参照します）。directives は文字列リテラルを検査する `v-` ディレクティブを列挙します。どちらも指定すると既定値を置き換えます。

## 悪い例

表示するテキストに、翻訳されない文字列をテンプレート内で直接書いています。

```vue annotate="remove:2"
<template>
<p>Translate me</p>
</template>
```

## 良い例

キーのラベルを裸の文字列ではなく `$t` から取得します。

```vue annotate="add:2"
<template>
<kbd>{{ $t("keyboard.forward") }}</kbd>
</template>
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/no-bare-strings-in-template": "warn"
    },
    "ruleOptions": {
      "vue/no-bare-strings-in-template": {
        "allowlist": [
          "/^[DRWXYmvx]$/u"
        ]
      }
    }
  },
});
```

設定したら `vp run lint` を実行します。

## 関連ページ

- [Vue ルール](../vue.md)
- [ルールのオプション](../options.md)
- [全ルール](../all.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_bare_strings_in_template.rs)
