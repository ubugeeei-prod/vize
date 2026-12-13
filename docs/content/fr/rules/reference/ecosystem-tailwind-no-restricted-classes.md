---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Interdit les noms et motifs de classes restreints par le projet."
---

# `ecosystem/tailwind-no-restricted-classes`

Interdit les noms et motifs de classes restreints par le projet.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Non | [Options des règles](/rules/options.md) |

Champ d’application : Templates des SFC Vue et appels aux fonctions configurées dans les modules JavaScript/TypeScript autonomes.

`linter.tailwind.callees` sélectionne les fonctions comme `cn`. Les appels non configurés et les classes autorisées sont ignorés. Aucune entrée CSS Tailwind n’est requise et la règle ne propose pas de correction automatique.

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
    },
    "tailwind": {
      "callees": [
        "cn"
      ]
    }
  },
});
```

Exécutez la tâche générée : `vp run lint`, ou `vp run vize:lint` lorsque `package.json` a déjà un script `lint`. Si ce nom est déjà un script de `package.json` ou une entrée de `run.tasks`, choisissez un nom inutilisé avec `options.tasks` dans le second argument de `defineConfig`, par exemple `{ tasks: { lint: 'vize-lint' } }`, puis exécutez `vp run vize-lint`.

## Voir aussi

- [Règles de l’écosystème et de Nuxt](../ecosystem.md)
- [Options des règles](/rules/options.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
