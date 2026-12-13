---
title: "ecosystem/tailwind-no-conflicting-classes"
description: "Disallow Tailwind CSS classes that override each other in one class list."
---

# `ecosystem/tailwind-no-conflicting-classes`

Disallow Tailwind CSS classes that override each other in one class list.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | None |

Applies to: Vue SFC templates and configured class helper calls in standalone JavaScript/TypeScript modules, using the project's Tailwind v4 CSS entry.

The same opt-in rule checks configured helper calls in standalone JavaScript and TypeScript. With `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` reports the authored `p-4`. Run `vize lint App.vue badge.ts` with the project's Tailwind v4 installed. Calls to other names, independent arguments and conditional branches stay separate; escaped strings and interpolation fragments are skipped. Options alone do not enable the rule, and no automatic edits are made.

## Bad

The later p-4 overrides p-2, because both set padding.

```vue annotate="remove:2"
<template>
  <div class="p-2 text-sm p-4">Tailwind</div>
</template>
```

## Good

One padding class remains with the font-size class.

```vue annotate="add:2"
<template>
  <div class="p-4 text-sm">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-conflicting-classes": "warn"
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
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_conflicting_classes.rs)
