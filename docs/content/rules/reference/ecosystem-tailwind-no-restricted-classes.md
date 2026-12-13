---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Disallow Tailwind CSS classes matching configured patterns."
---

# `ecosystem/tailwind-no-restricted-classes`

Disallow Tailwind CSS classes matching configured patterns.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | [Rule options](../options.md) |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

If the project already has a `lint` script, use `vp run vize:lint` instead of `vp run lint`.

## Bad

The configured pattern excludes text-red-500.

```vue annotate="remove:2"
<template>
  <div class="flex text-red-500">Notice</div>
</template>
```

## Good

The class text-current is allowed.

```vue annotate="add:2"
<template>
  <div class="flex text-current">Notice</div>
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
            "pattern": "^text-red-500$"
          }
        ]
      }
    }
  },
});
```

Then run `vp run lint`.

## Related

- [Ecosystem and Nuxt rules](../ecosystem.md)
- [Rule options](../options.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
