---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Interdit les noms et motifs de classes restreints par le projet."
---

# `ecosystem/tailwind-no-restricted-classes`

Interdit les noms et motifs de classes restreints par le projet.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Non | [Options des règles](/rules/options.md) |

Champ d’application : Templates des SFC Vue.

## Mauvais

Les deux occurrences de text-red-500 correspondent au motif interdit par le projet.

```vue annotate="remove:2,3"
<template>
  <div class="text-red-500" />
  <div :class="active ? 'text-red-500' : 'text-current'" />
</template>
```

## Bon

La même règle du projet autorise text-current.

```vue annotate="add:2,3"
<template>
  <div class="text-current" />
  <div :class="active ? 'text-current' : 'text-current'" />
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-restricted-classes": "warn"
    },
    "ruleOptions": {
      "ecosystem/tailwind-no-restricted-classes": {
        "restrict": [
          {
            "pattern": "^text-red-500$",
            "message": "Use a semantic color."
          }
        ]
      }
    }
  },
});
```

Si `package.json` définit déjà un script `lint`, exécutez `vp run vize:lint` pour choisir la tâche Vize générée. S’il définit à la fois `lint` et `vize:lint`, renommez la tâche générée avec `options.tasks` en passant `{ tasks: { lint: 'vize-lint' } }` comme second argument de `defineConfig`, puis exécutez `vp run vize-lint`. Sinon, exécutez `vp run lint`.

## Voir aussi

- [Règles de l’écosystème et de Nuxt](../ecosystem.md)
- [Options des règles](/rules/options.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
