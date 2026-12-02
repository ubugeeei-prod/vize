---
title: "ecosystem/tailwind-no-unnecessary-whitespace"
description: "Interdire les espaces inutiles dans les listes de classes Tailwind CSS."
---

# `ecosystem/tailwind-no-unnecessary-whitespace`

Interdire les espaces inutiles dans les listes de classes Tailwind CSS.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Oui | Aucune |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

La valeur de class commence et finit par un espace et sépare deux classes par deux espaces.

```vue annotate="remove:2"
<template>
  <div class=" flex  items-center ">Tailwind</div>
</template>
```

## Bon

Un seul espace sépare les classes, sans espace en début ni en fin de valeur.

```vue annotate="add:2"
<template>
  <div class="flex items-center">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-unnecessary-whitespace": "warn"
    }
  },
});
```

Lancez ensuite `vp run lint`.

## Voir aussi

- [Règles de l’écosystème et de Nuxt](../ecosystem.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_unnecessary_whitespace.rs)
