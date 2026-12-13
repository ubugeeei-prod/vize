---
title: "ecosystem/tailwind-no-restricted-classes"
description: "禁止项目限制的类名和模式。"
---

# `ecosystem/tailwind-no-restricted-classes`

禁止项目限制的类名和模式。

| 默认严重程度 | 预设 | 自动修复 | 选项 |
| --- | --- | --- | --- |
| `warning` | 无 | 不支持 | [规则选项](/rules/options.md) |

适用范围：Vue SFC 模板，以及独立 JavaScript/TypeScript 模块中已配置的辅助函数调用。

通过 `linter.tailwind.callees` 指定 `cn` 等辅助函数。未配置的调用和允许的类名不会被报告。此规则无需 Tailwind CSS 入口，也不提供自动修复。

## 错误示例

两个 text-red-500 都匹配项目禁止的类模式。

```vue annotate="remove:2,3"
<template>
  <div class="text-red-500" />
  <div :class="active ? 'text-red-500' : 'text-current'" />
</template>
```

## 正确示例

同一项目类策略允许 text-current。

```vue annotate="add:2,3"
<template>
  <div class="text-current" />
  <div :class="active ? 'text-current' : 'text-current'" />
</template>
```

## 配置（Vite+）

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-restricted-classes": "warn"
    },
    "ruleOptions": {
      "ecosystem/tailwind-no-restricted-classes": {
        "restrict": [
          {
            "pattern": "^text-red-500$",
            "message": "Use a semantic color."
          }
        ]
      }
    },
    "tailwind": {
      "callees": [
        "cn"
      ]
    }
  },
});
```

运行生成的任务：`vp run lint`；如果 `package.json` 中已有 `lint` 脚本，则运行 `vp run vize:lint`。如果该名称已被 `package.json` 脚本或 `run.tasks` 条目占用，请通过 `defineConfig` 第二个参数中的 `options.tasks` 选择一个未使用的名称，例如传入 `{ tasks: { lint: 'vize-lint' } }`，然后运行 `vp run vize-lint`。

## 相关页面

- [生态系统与 Nuxt 规则](../ecosystem.md)
- [规则选项](/rules/options.md)
- [全部规则](../all.md)
- [源代码](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
