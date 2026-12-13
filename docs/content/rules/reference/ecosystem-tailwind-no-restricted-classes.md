---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Disallow project-restricted class names and patterns in Vue templates."
---

# `ecosystem/tailwind-no-restricted-classes`

Disallow project-restricted class names and patterns in Vue templates.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | [Rule options](../options.md) |

Applies to: Vue SFC templates and configured helper calls in standalone JavaScript/TypeScript modules.

`linter.tailwind.callees` selects helpers such as `cn`. Unconfigured calls and allowed classes are ignored. No Tailwind CSS entry is required, and the rule offers no automatic fix.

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
    },
    "tailwind": {
      "callees": [
        "cn"
      ]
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
