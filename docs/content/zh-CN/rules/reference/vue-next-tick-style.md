---
title: "vue/next-tick-style"
description: "要求以 Promise 方式使用 nextTick。"
---

# `vue/next-tick-style`

要求以 Promise 方式使用 nextTick。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 不支持 | [规则选项](/rules/options.md) |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

默认的 "promise" 要求不带参数调用 `nextTick`，并 await 它返回的 Promise，或用 `.then` 链式调用。与 eslint-plugin-vue 一样，"callback" 要求恰好传入一个参数：`nextTick(() => focusInput())` 通过；而 `await nextTick(focusInput)` 或 `nextTick(focusInput).then(done)` 这样 await Promise 或调用 `.then` 的调用，即使只有一个参数也会被报告。规则只统计参数个数，不检查该参数是否为函数。两种风格都没有自动修复。选项不会启用规则。

## 错误示例

回调被传给了 `nextTick`。

```vue annotate="remove:3"
<script setup>
import { nextTick } from "vue"
nextTick(() => focusInput())
</script>
<template />
```

## 正确示例

代码等待 Promise 后再继续。

```vue annotate="add:3,4"
<script setup>
import { nextTick } from "vue"
await nextTick()
focusInput()
</script>
<template />
```

## 配置（Vite+）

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

然后运行 `vp run lint`。

## 与 eslint-plugin-vue 的差异

Vize 报告得更多。它检查所有 script 块，包括 `<script setup>` 和组件定义之外的调用，也会匹配 `vue` 命名空间导入上的 `nextTick`；eslint-plugin-vue 只检查组件选项对象内的调用。Vize 还会报告运行时确实调用了该导入、但被 eslint-plugin-vue 的作用域分析隐藏的调用：函数体或 `switch` 块声明了同名变量时的参数默认值和 `switch` 判别式，仅与类型别名、接口或类型参数同名的情况，以及 `import { "nextTick" as tick }`。Vize 还会穿过包裹被调用者的 TypeScript 表达式，例如 `(nextTick as any)(cb)`，并报告 `then` 为变量的 `nextTick()[then](done)`。Vize 在三种情况下报告得更少：`this[$nextTick](cb)` 或 `Vue[nextTick](cb)` 这样的计算成员调用，仅类型导入，以及经由可选调用、TypeScript 表达式或 `["then"]` 被 await 或 `.then` 的 Promise，例如 `await nextTick?.()` 或 `(nextTick() as Promise<void>).then(done)`。eslint-plugin-vue 会自动修复 "promise" 风格；Vize 只报告，不提供修复。

## 相关页面

- [Vue 规则](../vue.md)
- [规则选项](/rules/options.md)
- [全部规则](../all.md)
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/compatibility_sfc/next_tick_style.rs)
