---
title: "type/no-reactivity-loss"
description: "Interdire les instantanés ordinaires de valeurs réactives lors des affectations et des appels."
---

# `type/no-reactivity-loss`

Interdire les instantanés ordinaires de valeurs réactives lors des affectations et des appels.

| Gravité par défaut | Préréglages | Correction automatique | Options |
| --- | --- | --- | --- |
| `warning` | `nuxt`, `opinionated` | Non | Aucune |

Champ d’application : Informations de type dans les scripts et templates des SFC Vue et les fichiers TypeScript autonomes (.ts, .mts, .cts, .tsx) ; les fichiers de déclaration et JavaScript autonomes ne sont pas vérifiés.

Cette règle lit les informations de type de votre projet TypeScript (`tsconfig.json`) ; la configuration définit donc `typeAware: true`. `typeAware` seul n’active pas les règles à activer explicitement.

## Mauvais

`const count = state.count` prend un simple instantané numérique de la propriété réactive ; les mises à jour ultérieures de `state.count` ne sont donc pas répercutées dans cette liaison.

```vue annotate="remove:2,4"
<script setup lang="ts">
import { reactive } from "vue";
const state = reactive({ count: 0 });
const count = state.count;
</script>
```

## Bon

`toRef(state, "count")` maintient `count` relié à la propriété réactive d’origine plutôt que de copier sa valeur primitive actuelle.

```vue annotate="add:2,4"
<script setup lang="ts">
import { reactive, toRef } from "vue";
const state = reactive({ count: 0 });
const count = toRef(state, "count");
</script>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "type/no-reactivity-loss": "warn"
    },
    "typeAware": true
  },
});
```

Lancez ensuite `vp run lint`.

## Voir aussi

- [Règles de type et de script](../type-and-script.md)
- [Toutes les règles](../all.md)
- [Code source](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/opinionated/type_aware/no_reactivity_loss.rs)
