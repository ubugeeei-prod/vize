---
title: "ecosystem/tailwind-no-unknown-classes"
description: "Interdire les classes que Tailwind CSS ne génère pas."
---

# `ecosystem/tailwind-no-unknown-classes`

Interdire les classes que Tailwind CSS ne génère pas.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Non | [Options des règles](/rules/options.md) |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

rounded-wer est une faute de frappe pour laquelle Tailwind ne génère aucun CSS.

```vue annotate="remove:2"
<template>
  <div class="flex rounded-wer">Tailwind</div>
</template>
```

## Bon

rounded-lg est une classe que le système de design Tailwind génère.

```vue annotate="add:2"
<template>
  <div class="flex rounded-lg">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-unknown-classes": "warn"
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
- [Options des règles](/rules/options.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_unknown_classes.rs)
