---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Disallow project-restricted class names and patterns in Vue templates."
---

# `ecosystem/tailwind-no-restricted-classes`

Disallow project-restricted class names and patterns in Vue templates.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | [Rule options](../options.md) |

Applies to: Vue SFC templates.

## Bad

Both text-red-500 tokens match the project's restricted class pattern.

```vue annotate="remove:2,3"
<template>
  <div class="text-red-500" />
  <div :class="active ? 'text-red-500' : 'text-current'" />
</template>
```

## Good

text-current is allowed by the same project class policy.

```vue annotate="add:2,3"
<template>
  <div class="text-current" />
  <div :class="active ? 'text-current' : 'text-current'" />
</template>
```

## Configuration (Vite+)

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
    }
  },
});
```

If `package.json` already defines a `lint` script, run `vp run vize:lint` to select the generated Vize task. If it defines both `lint` and `vize:lint`, rename the generated task with `options.tasks` by passing `{ tasks: { lint: 'vize-lint' } }` as the second `defineConfig` argument, then run `vp run vize-lint`. Otherwise, run `vp run lint`.

## Related

- [Ecosystem and Nuxt rules](../ecosystem.md)
- [Rule options](../options.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
