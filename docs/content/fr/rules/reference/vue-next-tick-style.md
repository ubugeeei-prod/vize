---
title: "vue/next-tick-style"
description: "Exige le style Promise pour nextTick."
---

# `vue/next-tick-style`

Exige le style Promise pour nextTick.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | Aucune | Non | [Options des règles](/rules/options.md) |

Champ d’application : Templates et blocs des SFC Vue, avec le contexte du script requis par la règle.

Le style par défaut "promise" impose d'appeler `nextTick` sans argument et d'attendre la Promise renvoyée avec await ou de la faire suivre de `.then`. Comme dans eslint-plugin-vue, "callback" impose exactement un argument : `nextTick(() => focusInput())` est accepté, tandis que les appels précédés de await, comme `await nextTick(focusInput)`, ou chaînés avec `.then`, comme `nextTick(focusInput).then(done)`, sont signalés même avec un seul argument. La règle compte les arguments et ne vérifie pas que l'argument est une fonction. Aucun des deux styles n'a de correction automatique. Les options n'activent pas la règle.

## Mauvais

Un callback est passé à `nextTick`.

```vue annotate="remove:3"
<script setup>
import { nextTick } from "vue"
nextTick(() => focusInput())
</script>
<template />
```

## Bon

Le code attend la Promise avant de continuer.

```vue annotate="add:3,4"
<script setup>
import { nextTick } from "vue"
await nextTick()
focusInput()
</script>
<template />
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/next-tick-style": "warn"
    },
    "ruleOptions": {
      "vue/next-tick-style": "promise"
    }
  },
});
```

Lancez ensuite `vp run lint`.

## Différences avec eslint-plugin-vue

Vize signale davantage. Il vérifie tous les blocs script, y compris `<script setup>` et les appels hors d'une définition de composant, ainsi que `nextTick` sur un import d'espace de noms de `vue` ; eslint-plugin-vue ne vérifie que les appels situés dans un objet d'options de composant. Vize signale aussi les appels qui atteignent l'import à l'exécution et que l'analyse de portée d'eslint-plugin-vue masque : la valeur par défaut d'un paramètre ou le discriminant d'un `switch` lorsque le corps déclare le même nom, un nom partagé seulement avec un alias de type, une interface ou un paramètre de type, et `import { "nextTick" as tick }`. Il voit aussi à travers les enveloppes TypeScript autour de l'appelé, comme `(nextTick as any)(cb)`, et signale `nextTick()[then](done)`, où `then` est une variable. Vize signale moins dans trois cas : un appel par membre calculé, comme `this[$nextTick](cb)` ou `Vue[nextTick](cb)`, un import de type, et une Promise attendue ou chaînée à travers un appel optionnel, une enveloppe TypeScript ou `["then"]`, comme `await nextTick?.()` ou `(nextTick() as Promise<void>).then(done)`. eslint-plugin-vue corrige automatiquement le style "promise" ; Vize signale sans corriger.

## Voir aussi

- [Règles Vue](../vue.md)
- [Options des règles](/rules/options.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/compatibility_sfc/next_tick_style.rs)
