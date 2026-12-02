---
title: "ecosystem/tailwind-enforce-consistent-class-order"
description: "Imposer l’ordre des classes défini par Tailwind CSS."
---

# `ecosystem/tailwind-enforce-consistent-class-order`

Imposer l’ordre des classes défini par Tailwind CSS.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Oui | Aucune |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

text-sm, p-4 et flex ne suivent pas l’ordre de Tailwind.

```vue annotate="remove:2"
<template>
  <div class="text-sm p-4 flex">Tailwind</div>
</template>
```

## Bon

flex, p-4 et text-sm suivent l’ordre de Tailwind.

```vue annotate="add:2"
<template>
  <div class="flex p-4 text-sm">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-consistent-class-order": "warn"
    },
    "tailwind": {
      "entry": "./src/app.css"
    }
  },
});
```

Lancez ensuite `vp run lint`.

## Voir aussi

- [Règles de l’écosystème et de Nuxt](../ecosystem.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_class_order.rs)
