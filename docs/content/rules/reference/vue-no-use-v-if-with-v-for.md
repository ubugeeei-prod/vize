---
title: "vue/no-use-v-if-with-v-for"
description: "Disallow using `v-if` on the same element as `v-for`."
---

# `vue/no-use-v-if-with-v-for`

Disallow using `v-if` on the same element as `v-for`.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | `essential`, `happy-path`, `nuxt`, `ecosystem`, `opinionated` | No | [Rule options](../options.md) |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

## Bad

The same list element combines v-if and v-for. In Vue 3, v-if is evaluated before v-for and cannot read the loop binding on that element.

```vue annotate="remove:2,3,4"
<template>
  <li v-for="item in items" v-if="showAll" :key="item.id">
    {{ item.name }}
  </li>
</template>
```

## Good

The wrapping template owns v-for, so the child can use item in its v-if without changing the lint options.

```vue annotate="add:2,3,4"
<template>
  <template v-for="item in items" :key="item.id">
    <li v-if="item.visible">{{ item.name }}</li>
  </template>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/no-use-v-if-with-v-for": "warn"
    }
  },
});
```

Then run `vp run lint`.

## Related

- [Vue rules](../vue.md)
- [Rule options](../options.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_use_v_if_with_v_for.rs)
