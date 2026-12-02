---
title: "ecosystem/tailwind-no-unknown-classes"
description: "禁止使用 Tailwind CSS 不会生成的类。"
---

# `ecosystem/tailwind-no-unknown-classes`

禁止使用 Tailwind CSS 不会生成的类。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 不支持 | [规则选项](/rules/options.md) |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

## 错误示例

rounded-wer 是拼写错误，Tailwind 不会为它生成 CSS。

```vue annotate="remove:2"
<template>
  <div class="flex rounded-wer">Tailwind</div>
</template>
```

## 正确示例

rounded-lg 是 Tailwind 设计系统会生成的类。

```vue annotate="add:2"
<template>
  <div class="flex rounded-lg">Tailwind</div>
</template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-unknown-classes": "warn"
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
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_unknown_classes.rs)
