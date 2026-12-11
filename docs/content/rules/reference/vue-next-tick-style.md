---
title: "vue/next-tick-style"
description: "Enforce Promise-style nextTick usage."
---

# `vue/next-tick-style`

Enforce Promise-style nextTick usage.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | [Rule options](../options.md) |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

The default "promise" style requires calling `nextTick` without arguments and awaiting the Promise it returns or following it with `.then`. As in eslint-plugin-vue, "callback" requires exactly one argument instead: `nextTick(() => focusInput())` passes, while a call whose Promise is awaited or followed by `.then`, such as `await nextTick(focusInput)` or `nextTick(focusInput).then(done)`, is reported even with one argument. The rule counts arguments and does not check that the argument is a function. Neither style has an automatic fix. Options do not enable the rule.

## Bad

A callback is passed to `nextTick`.

```vue annotate="remove:3"
<script setup>
import { nextTick } from "vue"
nextTick(() => focusInput())
</script>
<template />
```

## Good

The code awaits the Promise before continuing.

```vue annotate="add:3,4"
<script setup>
import { nextTick } from "vue"
await nextTick()
focusInput()
</script>
<template />
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/next-tick-style": "warn"
    },
    "ruleOptions": {
      "vue/next-tick-style": "promise"
    }
  },
});
```

Then run `vp run lint`.

## Differences from eslint-plugin-vue

Vize reports more. It checks every script block, including `<script setup>` and calls outside a component definition, and `nextTick` on a namespace import of `vue`; eslint-plugin-vue checks only calls inside a component options object. It also reports calls that reach the import at run time and that the scope analysis of eslint-plugin-vue hides: a parameter default or a `switch` discriminant when the body declares the same name, a name shared only with a type alias, an interface or a type parameter, and `import { "nextTick" as tick }`. It also sees through TypeScript wrappers around the callee, such as `(nextTick as any)(cb)`, and reports `nextTick()[then](done)`, where `then` is a variable. Vize reports less in three cases: a computed callee such as `this[$nextTick](cb)` or `Vue[nextTick](cb)`, a type-only import, and a Promise that is awaited or chained through an optional call, a TypeScript wrapper or `["then"]`, such as `await nextTick?.()` or `(nextTick() as Promise<void>).then(done)`. eslint-plugin-vue fixes the "promise" style automatically; Vize reports without a fix.

## Related

- [Vue rules](../vue.md)
- [Rule options](../options.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/compatibility_sfc/next_tick_style.rs)
