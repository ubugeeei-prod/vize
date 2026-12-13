---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Interdire les classes Tailwind CSS qui correspondent aux motifs configurés."
---

# `ecosystem/tailwind-no-restricted-classes`

Interdire les classes Tailwind CSS qui correspondent aux motifs configurés.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Non | [Options des règles](/rules/options.md) |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

Si le projet possède déjà un script `lint`, utilisez `vp run vize:lint` à la place de `vp run lint`.

## Mauvais

La classe text-red-500 correspond au motif interdit.

```vue annotate="remove:2"
<template>
  <div class="flex text-red-500">Notice</div>
</template>
```

## Bon

La classe text-current est autorisée.

```vue annotate="add:2"
<template>
  <div class="flex text-current">Notice</div>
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
            "pattern": "^text-red-500$"
          }
        ]
      }
    }
  },
});
```

Lancez ensuite `vp run lint`.

## Voir aussi

- [Règles de l’écosystème et de Nuxt](../ecosystem.md)
- [Options des règles](/rules/options.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
