---
title: "ecosystem/tailwind-enforce-canonical-classes"
description: "要求使用 Tailwind CSS 的规范写法书写类。"
---

# `ecosystem/tailwind-enforce-canonical-classes`

要求使用 Tailwind CSS 的规范写法书写类。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 支持 | 无 |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

## 错误示例

p-[16px] 把主题中的值写成了任意值。

```vue annotate="remove:2"
<template>
  <div class="flex p-[16px]">Tailwind</div>
</template>
```

## 正确示例

p-4 是 Tailwind 对同一 padding 的写法。

```vue annotate="add:2"
<template>
  <div class="flex p-4">Tailwind</div>
</template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-canonical-classes": "warn"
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
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_canonical_classes.rs)
