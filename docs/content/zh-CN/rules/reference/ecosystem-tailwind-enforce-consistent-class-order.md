---
title: "ecosystem/tailwind-enforce-consistent-class-order"
description: "要求按 Tailwind CSS 自身的顺序排列类。"
---

# `ecosystem/tailwind-enforce-consistent-class-order`

要求按 Tailwind CSS 自身的顺序排列类。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 支持 | 无 |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

## 错误示例

text-sm、p-4 和 flex 没有按 Tailwind 的顺序排列。

```vue annotate="remove:2"
<template>
  <div class="text-sm p-4 flex">Tailwind</div>
</template>
```

## 正确示例

flex、p-4 和 text-sm 按 Tailwind 的顺序排列。

```vue annotate="add:2"
<template>
  <div class="flex p-4 text-sm">Tailwind</div>
</template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-consistent-class-order": "warn"
    },
    "tailwind": {
      "entry": "./src/app.css"
    }
  },
});
```

然后运行 `vp run lint`。

## 相关页面

- [生态系统与 Nuxt 规则](../ecosystem.md)
- [全部规则](../all.md)
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_class_order.rs)
