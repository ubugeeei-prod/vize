---
title: "parser/script"
description: "リンターが報告するスクリプトの構文エラーと、その修正方法を説明します。"
---

<!-- Reviewed translation; source: rules/reference/parser-script.md -->

# `parser/script`

スクリプトに構文エラーがあるとき、リンターがこのエラーを報告します。
プリセットのルール一覧とは別に発生する処理上の診断です。自動修正はありません。

## 診断が出る条件

構文エラーのあるスクリプトごとに、パーサーが示す位置へエラーを 1 件出します。
Vue SFC では、元の `.vue` ファイル内の位置を示します。JavaScript と TypeScript の
モジュールも対象です。有効なルールの組み合わせには左右されません。

パーサーが解析を続けられない場合、そのスクリプトはスクリプトのルールで検査できず、何を宣言しているかも分かりません。
テンプレートの「変数が定義されていない」のように、読み取れなかったことだけが原因の診断は
出しません。スクリプトを必要としないルールは、そのまま実行します。

`src` による読み込みと、`lang="coffee"` のようなほかの `lang` のブロックは報告しません。
Flow のファイルと、トップレベルで `return` する CommonJS モジュールも報告しません。
型注釈のある JavaScript は、`@flow` コメントがなくても Flow とみなし、構文を検査しません。

## 悪い例

初期化子がありません。

```vue
<script setup lang="ts">
const count: number = ;
</script>

<template>
  <p>{{ count }}</p>
</template>
```

## 良い例

```vue
<script setup lang="ts">
const count: number = 1;
</script>

<template>
  <p>{{ count }}</p>
</template>
```

## 修正方法

報告された位置のメッセージを読み、構文を直してから lint を再実行してください。
それまで検査できなかった箇所の診断が、次の実行で新しく出る場合があります。

## 関連ページ

- [ネイティブの lint 実行設定](../../guide/lint-execution.md)
- [`parser/sfc`](./parser-sfc.md)
- [`parser/template`](./parser-template.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/linter/engine/parse_diagnostics/script.rs)
