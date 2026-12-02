---
title: "ecosystem/tailwind-no-deprecated-classes"
description: "Interdire les noms de classes Tailwind CSS remplacés par Tailwind v4."
---

# `ecosystem/tailwind-no-deprecated-classes`

Interdire les noms de classes Tailwind CSS remplacés par Tailwind v4.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Oui | Aucune |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

flex-grow est l’ancien nom que Tailwind v4 a remplacé par grow.

```vue annotate="remove:2"
<template>
  <div class="flex flex-grow">Tailwind</div>
</template>
```

## Bon

grow est le nom actuel du même CSS.

```vue annotate="add:2"
<template>
  <div class="flex grow">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-deprecated-classes": "warn"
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
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_deprecated_classes.rs)
