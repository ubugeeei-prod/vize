---
title: "vue/no-v-model-on-scope-variable"
description: "禁止在 `v-for` 或 `v-slot` 变量上使用 `v-model`。"
---

# `vue/no-v-model-on-scope-variable`

禁止在 `v-for` 或 `v-slot` 变量上使用 `v-model`。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `error` | 无 | 不支持 | 无 |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

当 `v-model` 的整个目标是 `v-for` 别名或插槽 prop 时，这条按需启用的规则会报告，包括外面有括号或 TypeScript 断言的情况。Vue 编译器同样拒绝这样的模板。`item.name` 这样的成员可写，不作检查。没有自动修复。

## 错误示例

`item` 是生成的循环函数的参数，对它赋值无法更新 `items`。

```vue annotate="remove:1"
<template><input v-for="item in items" :key="item" v-model="item" /></template>
```

## 正确示例

`items[index]` 会写入源列表中的对应元素。

```vue annotate="add:1"
<template><input v-for="(item, index) in items" :key="index" v-model="items[index]" /></template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/no-v-model-on-scope-variable": "error"
    }
  },
});
```

然后运行 `vp run lint`。

## 相关页面

- [Vue 规则](../vue.md)
- [全部规则](../all.md)
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_v_model_on_scope_variable.rs)
