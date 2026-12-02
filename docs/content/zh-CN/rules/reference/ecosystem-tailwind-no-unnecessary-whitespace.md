---
title: "ecosystem/tailwind-no-unnecessary-whitespace"
description: "禁止 Tailwind CSS 类列表中出现多余的空白。"
---

# `ecosystem/tailwind-no-unnecessary-whitespace`

禁止 Tailwind CSS 类列表中出现多余的空白。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 支持 | 无 |

适用范围：Vue SFC 模板和代码块，包括规则所需的脚本上下文。

## 错误示例

class 的值以空格开头和结尾，并用两个空格分隔两个类。

```vue annotate="remove:2"
<template>
  <div class=" flex  items-center ">Tailwind</div>
</template>
```

## 正确示例

类之间只用一个空格分隔，值的开头和结尾没有空格。

```vue annotate="add:2"
<template>
  <div class="flex items-center">Tailwind</div>
</template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-unnecessary-whitespace": "warn"
    }
  },
});
```

然后运行 `vp run lint`。

## 相关页面

- [生态系统与 Nuxt 规则](../ecosystem.md)
- [全部规则](../all.md)
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_unnecessary_whitespace.rs)
