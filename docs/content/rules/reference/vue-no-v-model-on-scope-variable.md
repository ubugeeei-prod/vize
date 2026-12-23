---
title: "vue/no-v-model-on-scope-variable"
description: "Disallow `v-model` on a `v-for` or `v-slot` variable."
---

# `vue/no-v-model-on-scope-variable`

Disallow `v-model` on a `v-for` or `v-slot` variable.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `error` | None | No | None |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

This opt-in rule reports a `v-model` whose whole target is a `v-for` alias or a slot prop, also through parentheses or a TypeScript assertion. The Vue compiler rejects the same template. A member such as `item.name` is writable and is left alone. There is no automatic fix.

## Bad

`item` is a parameter of the generated loop function, so assigning it cannot update `items`.

```vue annotate="remove:1"
<template><input v-for="item in items" :key="item" v-model="item" /></template>
```

## Good

`items[index]` writes the entry of the source list.

```vue annotate="add:1"
<template><input v-for="(item, index) in items" :key="index" v-model="items[index]" /></template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/no-v-model-on-scope-variable": "error"
    }
  },
});
```

Then run `vp run lint`.

## Related

- [Vue rules](../vue.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_v_model_on_scope_variable.rs)
