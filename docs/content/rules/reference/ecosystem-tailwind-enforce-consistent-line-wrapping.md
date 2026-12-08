---
title: "ecosystem/tailwind-enforce-consistent-line-wrapping"
description: "Enforce consistent line wrapping of long Tailwind CSS class lists."
---

# `ecosystem/tailwind-enforce-consistent-line-wrapping`

Enforce consistent line wrapping of long Tailwind CSS class lists.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | Yes | [Rule options](../options.md) |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

## Bad

The class list makes its line longer than 80 characters.

```vue annotate="remove:2"
<template>
  <div class="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">Card</div>
</template>
```

## Good

The classes wrap onto indented lines within 80 characters.

```vue annotate="add:2,3,4,5"
<template>
  <div class="
    flex items-center justify-between gap-4 rounded-lg border border-slate-200
    bg-white p-4 shadow-sm
  ">Card</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-consistent-line-wrapping": "warn"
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
- [Rule options](../options.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_line_wrapping.rs)
