---
title: "ecosystem/tailwind-no-conflicting-classes"
description: "Interdire les classes Tailwind CSS qui se remplacent dans une même liste."
---

# `ecosystem/tailwind-no-conflicting-classes`

Interdire les classes Tailwind CSS qui se remplacent dans une même liste.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Non | Aucune |

Champ d’application : Templates de SFC Vue et appels de helpers de classes configurés dans des modules JavaScript/TypeScript autonomes, avec le point d’entrée CSS Tailwind v4 du projet.

La même règle optionnelle vérifie les helpers configurés dans les modules JavaScript et TypeScript autonomes. Avec `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` signale le `p-4` du code d’origine. Installez le Tailwind v4 du projet, puis exécutez `vize lint App.vue badge.ts`. Les appels à d’autres noms, les arguments indépendants et les branches conditionnelles restent séparés ; les chaînes avec échappements et les classes partielles des interpolations sont ignorées. Les options seules n’activent pas la règle et aucune modification automatique n’est effectuée.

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
