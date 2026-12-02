---
title: "ecosystem/tailwind-no-duplicate-classes"
description: "禁止 Tailwind CSS 类列表中出现重复的类。"
---

# `ecosystem/tailwind-no-duplicate-classes`

禁止 Tailwind CSS 类列表中出现重复的类。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 支持 | 无 |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

## 错误示例

传给 cn() 的列表重复了 flex 类。

```vue annotate="remove:2"
<template>
  <div :class="cn('flex p-2 flex', active && 'font-bold')">Tailwind</div>
</template>
```

## 正确示例

列表中的每个类只出现一次。

```vue annotate="add:2"
<template>
  <div :class="cn('flex p-2', active && 'font-bold')">Tailwind</div>
</template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-duplicate-classes": "warn"
    }
  },
});
```

然后运行 `vp run lint`。

## 相关页面

- [生态系统与 Nuxt 规则](../ecosystem.md)
- [全部规则](../all.md)
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_duplicate_classes.rs)
