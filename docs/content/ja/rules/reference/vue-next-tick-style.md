---
title: "vue/next-tick-style"
description: "nextTick を Promise 形式で使います。"
---

# `vue/next-tick-style`

nextTick を Promise 形式で使います。

| 既定の重大度 | プリセット | 自動修正 | オプション |
| --- | --- | --- | --- |
| `warning` | なし | なし | [ルールのオプション](../options.md) |

適用範囲：Vue SFC のテンプレートと各ブロック。ルールに必要な script の文脈も例に含めています。

既定の "promise" は、`nextTick` を引数なしで呼び、返る Promise を await するか `.then` でつなぐことを要求します。eslint-plugin-vue と同じく、"callback" は引数をちょうど 1 つ渡すことを要求します。`nextTick(() => focusInput())` は報告されません。`await nextTick(focusInput)` や `nextTick(focusInput).then(done)` のように Promise を await するか `.then` でつなぐ呼び出しは、引数が 1 つでも報告されます。ルールは引数の数だけを数え、引数が関数かどうかは検査しません。どちらのスタイルにも自動修正はありません。オプションだけではルールは有効になりません。

## 悪い例

`nextTick` にコールバックを渡しています。

```vue annotate="remove:3"
<script setup>
import { nextTick } from "vue"
nextTick(() => focusInput())
</script>
<template />
```

## 良い例

Promise を await してから処理を続けます。

```vue annotate="add:3,4"
<script setup>
import { nextTick } from "vue"
await nextTick()
focusInput()
</script>
<template />
```

## 設定（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/next-tick-style": "warn"
    },
    "ruleOptions": {
      "vue/next-tick-style": "promise"
    }
  },
});
```

設定したら `vp run lint` を実行します。

## eslint-plugin-vue との差異

Vize のほうが多く報告します。`<script setup>` やコンポーネント定義の外にある呼び出しを含め、すべての script ブロックを検査し、`vue` の名前空間インポートに対する `nextTick` も対象にします。eslint-plugin-vue はコンポーネントのオプションオブジェクト内の呼び出しだけを検査します。また、実行時にはインポートを呼び出すのに eslint-plugin-vue のスコープ解析では隠れる呼び出しも報告します。関数本体や `switch` ブロックが同じ名前を宣言している場合の引数の既定値と `switch` の判別式、型エイリアス・インターフェース・型パラメーターとだけ名前が重なる場合、`import { "nextTick" as tick }` です。さらに `(nextTick as any)(cb)` のように呼び出し先を包む TypeScript の式も透過して扱い、`then` が変数である `nextTick()[then](done)` も報告します。逆に、`this[$nextTick](cb)` や `Vue[nextTick](cb)` のような計算されたメンバーの呼び出し、型のみのインポート、そして `await nextTick?.()` や `(nextTick() as Promise<void>).then(done)` のように、オプショナル呼び出し・TypeScript の式・`["then"]` を通して await または `.then` される Promise は Vize では報告しません。eslint-plugin-vue は "promise" スタイルを自動修正しますが、Vize は修正せずに報告します。

## 関連ページ

- [Vue ルール](../vue.md)
- [ルールのオプション](../options.md)
- [全ルール](../all.md)
- [ソースコード](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/compatibility_sfc/next_tick_style.rs)
