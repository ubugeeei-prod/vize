---
title: "ecosystem/tailwind-no-deprecated-classes"
description: "Disallow Tailwind CSS class names that Tailwind v4 replaced."
---

# `ecosystem/tailwind-no-deprecated-classes`

Disallow Tailwind CSS class names that Tailwind v4 replaced.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | Yes | None |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

## Bad

flex-grow is the legacy name Tailwind v4 replaced with grow.

```vue annotate="remove:2"
<template>
  <div class="flex flex-grow">Tailwind</div>
</template>
```

## Good

grow is the current name for the same CSS.

```vue annotate="add:2"
<template>
  <div class="flex grow">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-deprecated-classes": "warn"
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
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_deprecated_classes.rs)
