---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Disallow project-restricted class names and patterns in templates and module helpers."
---

# `ecosystem/tailwind-no-restricted-classes`

Disallow project-restricted class names and patterns in templates and module helpers.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | [Rule options](../options.md) |

Applies to: Vue SFC templates and configured helper calls in standalone JavaScript and TypeScript modules.

With `linter.tailwind.callees: ['cn']` and the restrictions below, `cn('text-red-500')` reports the class in a standalone module. Unconfigured calls, escaped strings and partial classes joined to interpolations are skipped. No Tailwind installation or CSS entry is required.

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

Run the generated task: `vp run lint`, or `vp run vize:lint` when `package.json` already has a `lint` script. If that name is already a `package.json` script or a `run.tasks` entry, choose an unused name with `options.tasks` in the second `defineConfig` argument, for example `{ tasks: { lint: 'vize-lint' } }`, then run `vp run vize-lint`.

## Related

- [Ecosystem and Nuxt rules](../ecosystem.md)
- [Rule options](../options.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
