---
title: "ecosystem/tailwind-no-unknown-classes"
description: "Disallow classes that Tailwind CSS does not generate."
---

# `ecosystem/tailwind-no-unknown-classes`

Disallow classes that Tailwind CSS does not generate.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | [Rule options](../options.md) |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

## Bad

rounded-wer is a typo that Tailwind generates no CSS for.

```vue annotate="remove:2"
<template>
  <div class="flex rounded-wer">Tailwind</div>
</template>
```

## Good

rounded-lg is a class the Tailwind design system generates.

```vue annotate="add:2"
<template>
  <div class="flex rounded-lg">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-unknown-classes": "warn"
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
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_unknown_classes.rs)
