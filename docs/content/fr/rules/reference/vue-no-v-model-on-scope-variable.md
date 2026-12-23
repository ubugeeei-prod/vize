---
title: "vue/no-v-model-on-scope-variable"
description: "Interdire `v-model` sur une variable de `v-for` ou de `v-slot`."
---

# `vue/no-v-model-on-scope-variable`

Interdire `v-model` sur une variable de `v-for` ou de `v-slot`.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `error` | Aucune | Non | Aucune |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

Cette règle facultative signale un `v-model` dont la cible entière est une variable de `v-for` ou une prop de slot, y compris entre parenthèses ou dans une assertion TypeScript. Le compilateur Vue rejette le même template. Un membre comme `item.name` est modifiable et n’est pas signalé. Il n’y a pas de correction automatique.

## Mauvais

`item` est un paramètre de la fonction de boucle générée ; lui affecter une valeur ne met pas à jour `items`.

```vue annotate="remove:1"
<template><input v-for="item in items" :key="item" v-model="item" /></template>
```

## Bon

`items[index]` écrit dans l’élément de la liste source.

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

Lancez ensuite `vp run lint`.

## Voir aussi

- [Règles Vue](../vue.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_v_model_on_scope_variable.rs)
