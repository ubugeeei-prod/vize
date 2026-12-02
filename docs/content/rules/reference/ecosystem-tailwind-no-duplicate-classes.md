---
title: "ecosystem/tailwind-no-duplicate-classes"
description: "Disallow duplicate classes in Tailwind CSS class lists."
---

# `ecosystem/tailwind-no-duplicate-classes`

Disallow duplicate classes in Tailwind CSS class lists.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | Yes | None |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

## Bad

The list passed to cn() repeats the flex class.

```vue annotate="remove:2"
<template>
  <div :class="cn('flex p-2 flex', active && 'font-bold')">Tailwind</div>
</template>
```

## Good

Each class appears once in the list.

```vue annotate="add:2"
<template>
  <div :class="cn('flex p-2', active && 'font-bold')">Tailwind</div>
</template>
```

## Configuration (Vite+)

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

Then run `vp run lint`.

## Related

- [Ecosystem and Nuxt rules](../ecosystem.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_duplicate_classes.rs)
