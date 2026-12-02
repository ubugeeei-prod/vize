---
title: "ecosystem/tailwind-enforce-canonical-classes"
description: "Imposer l’écriture canonique des classes Tailwind CSS."
---

# `ecosystem/tailwind-enforce-canonical-classes`

Imposer l’écriture canonique des classes Tailwind CSS.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Oui | Aucune |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

p-[16px] écrit une valeur du thème comme valeur arbitraire.

```vue annotate="remove:2"
<template>
  <div class="flex p-[16px]">Tailwind</div>
</template>
```

## Bon

p-4 est l’écriture Tailwind du même padding.

```vue annotate="add:2"
<template>
  <div class="flex p-4">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-canonical-classes": "warn"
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
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_canonical_classes.rs)
