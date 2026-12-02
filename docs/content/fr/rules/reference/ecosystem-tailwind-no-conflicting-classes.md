---
title: "ecosystem/tailwind-no-conflicting-classes"
description: "Interdire les classes Tailwind CSS qui se remplacent dans une même liste."
---

# `ecosystem/tailwind-no-conflicting-classes`

Interdire les classes Tailwind CSS qui se remplacent dans une même liste.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Non | Aucune |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

Le p-4 placé après remplace p-2, car les deux définissent padding.

```vue annotate="remove:2"
<template>
  <div class="p-2 text-sm p-4">Tailwind</div>
</template>
```

## Bon

Une seule classe de padding reste, avec la classe de taille de police.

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

Lancez ensuite `vp run lint`.

## Voir aussi

- [Règles de l’écosystème et de Nuxt](../ecosystem.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_conflicting_classes.rs)
