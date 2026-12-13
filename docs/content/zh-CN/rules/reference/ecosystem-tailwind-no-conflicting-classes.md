---
title: "ecosystem/tailwind-no-conflicting-classes"
description: "禁止在同一类列表中出现相互覆盖的 Tailwind CSS 类。"
---

# `ecosystem/tailwind-no-conflicting-classes`

禁止在同一类列表中出现相互覆盖的 Tailwind CSS 类。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 不支持 | 无 |

适用范围：Vue SFC 模板，以及独立 JavaScript/TypeScript 模块中已配置的类名 helper 调用；使用项目的 Tailwind v4 CSS 入口。

同一条按需启用的规则也会检查独立 JavaScript 和 TypeScript 中配置的 helper。设置 `linter.tailwind: { entry: './app.css', callees: ['cn'] }` 后，`export const badge = cn('p-2 p-4')` 会在原始代码的 `p-4` 上报告诊断。安装项目所需的 Tailwind v4，然后运行 `vize lint App.vue badge.ts`。其他函数名、独立参数和条件分支分别处理；跳过带转义的字符串和插值中的不完整类名。仅设置选项不会启用规则，也不会自动修改代码。

## 错误示例

后面的 p-4 覆盖了 p-2，因为两者都设置 padding。

```vue annotate="remove:2"
<template>
  <div class="p-2 text-sm p-4">Tailwind</div>
</template>
```

## 正确示例

只保留一个 padding 类，并与字号类搭配。

```vue annotate="add:2"
<template>
  <div class="p-4 text-sm">Tailwind</div>
</template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-conflicting-classes": "warn"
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
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_conflicting_classes.rs)
