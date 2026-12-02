---
title: "ecosystem/tailwind-enforce-consistent-class-order"
description: "Enforce Tailwind CSS's own order of classes."
---

# `ecosystem/tailwind-enforce-consistent-class-order`

Enforce Tailwind CSS's own order of classes.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | Yes | None |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

## Bad

text-sm, p-4 and flex are not in Tailwind's order.

```vue annotate="remove:2"
<template>
  <div class="text-sm p-4 flex">Tailwind</div>
</template>
```

## Good

flex, p-4 and text-sm follow Tailwind's order.

```vue annotate="add:2"
<template>
  <div class="flex p-4 text-sm">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-consistent-class-order": "warn"
    },
    "tailwind": {
      "entry": "./src/app.css"
    }
  },
});
```

Then run `vp run lint`.

## Related

- [Ecosystem and Nuxt rules](../ecosystem.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_class_order.rs)
