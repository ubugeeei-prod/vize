---
title: "ecosystem/tailwind-enforce-consistent-line-wrapping"
description: "Imposer un retour à la ligne cohérent pour les longues listes de classes Tailwind CSS."
---

# `ecosystem/tailwind-enforce-consistent-line-wrapping`

Imposer un retour à la ligne cohérent pour les longues listes de classes Tailwind CSS.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Oui | [Options des règles](/rules/options.md) |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

La liste de classes rend sa ligne plus longue que 80 caractères.

```vue annotate="remove:2"
<template>
  <div class="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">Card</div>
</template>
```

## Bon

Les classes passent sur des lignes indentées de moins de 80 caractères.

```vue annotate="add:2,3,4,5"
<template>
  <div class="
    flex items-center justify-between gap-4 rounded-lg border border-slate-200
    bg-white p-4 shadow-sm
  ">Card</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-consistent-line-wrapping": "warn"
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
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_line_wrapping.rs)
