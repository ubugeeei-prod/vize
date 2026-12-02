---
title: "ecosystem/tailwind-no-deprecated-classes"
description: "禁止使用 Tailwind v4 已替换的 Tailwind CSS 类名。"
---

# `ecosystem/tailwind-no-deprecated-classes`

禁止使用 Tailwind v4 已替换的 Tailwind CSS 类名。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 支持 | 无 |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

## 错误示例

flex-grow 是 Tailwind v4 已用 grow 替换的旧名称。

```vue annotate="remove:2"
<template>
  <div class="flex flex-grow">Tailwind</div>
</template>
```

## 正确示例

grow 是同一 CSS 的当前名称。

```vue annotate="add:2"
<template>
  <div class="flex grow">Tailwind</div>
</template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-deprecated-classes": "warn"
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
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_deprecated_classes.rs)
