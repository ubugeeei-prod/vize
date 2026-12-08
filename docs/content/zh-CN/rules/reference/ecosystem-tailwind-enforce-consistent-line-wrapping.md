---
title: "ecosystem/tailwind-enforce-consistent-line-wrapping"
description: "要求以一致的方式换行较长的 Tailwind CSS 类列表。"
---

# `ecosystem/tailwind-enforce-consistent-line-wrapping`

要求以一致的方式换行较长的 Tailwind CSS 类列表。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 支持 | [规则选项](/rules/options.md) |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

## 错误示例

类列表使这一行超过 80 个字符。

```vue annotate="remove:2"
<template>
  <div class="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">Card</div>
</template>
```

## 正确示例

类换行到缩进的行中，每行不超过 80 个字符。

```vue annotate="add:2,3,4,5"
<template>
  <div class="
    flex items-center justify-between gap-4 rounded-lg border border-slate-200
    bg-white p-4 shadow-sm
  ">Card</div>
</template>
```

## 配置（Vite+）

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

然后运行 `vp run lint`。

## 相关页面

- [生态系统与 Nuxt 规则](../ecosystem.md)
- [规则选项](/rules/options.md)
- [全部规则](../all.md)
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_line_wrapping.rs)
