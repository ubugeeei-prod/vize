---
title: "ecosystem/tailwind-enforce-canonical-classes"
description: "Enforce Tailwind CSS's canonical spelling of classes."
---

# `ecosystem/tailwind-enforce-canonical-classes`

Enforce Tailwind CSS's canonical spelling of classes.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | Yes | None |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

## Bad

p-[16px] spells a theme value as an arbitrary value.

```vue annotate="remove:2"
<template>
  <div class="flex p-[16px]">Tailwind</div>
</template>
```

## Good

p-4 is Tailwind's spelling of the same padding.

```vue annotate="add:2"
<template>
  <div class="flex p-4">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-canonical-classes": "warn"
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
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_canonical_classes.rs)
