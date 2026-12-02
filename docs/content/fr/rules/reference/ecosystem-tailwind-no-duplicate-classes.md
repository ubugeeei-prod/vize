---
title: "ecosystem/tailwind-no-duplicate-classes"
description: "Interdire les classes en double dans les listes de classes Tailwind CSS."
---

# `ecosystem/tailwind-no-duplicate-classes`

Interdire les classes en double dans les listes de classes Tailwind CSS.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Oui | Aucune |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

## Mauvais

La liste passée à cn() répète la classe flex.

```vue annotate="remove:2"
<template>
  <div :class="cn('flex p-2 flex', active && 'font-bold')">Tailwind</div>
</template>
```

## Bon

Chaque classe n’apparaît qu’une fois dans la liste.

```vue annotate="add:2"
<template>
  <div :class="cn('flex p-2', active && 'font-bold')">Tailwind</div>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-duplicate-classes": "warn"
    }
  },
});
```

Lancez ensuite `vp run lint`.

## Voir aussi

- [Règles de l’écosystème et de Nuxt](../ecosystem.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_duplicate_classes.rs)
