---
title: "vue/no-use-v-if-with-v-for"
description: "Interdire `v-if` sur le même élément que `v-for`."
---

# `vue/no-use-v-if-with-v-for`

Interdire `v-if` sur le même élément que `v-for`.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | `essential`, `happy-path`, `nuxt`, `ecosystem`, `opinionated` | Non | [Options des règles](/rules/options.md) |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

Le même élément combine v-if et v-for. Dans Vue 3, v-if est évalué en premier et ne peut pas accéder à la variable de la boucle sur cet élément.

```vue annotate="remove:2,3,4"
<template>
  <li v-for="item in items" v-if="showAll" :key="item.id">
    {{ item.name }}
  </li>
</template>
```

## Bon

Le template parent porte v-for. L’élément enfant peut utiliser item dans son v-if sans changer les options de lint.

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

Lancez ensuite `vp run lint`.

## Voir aussi

- [Règles Vue](../vue.md)
- [Options des règles](/rules/options.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_use_v_if_with_v_for.rs)
