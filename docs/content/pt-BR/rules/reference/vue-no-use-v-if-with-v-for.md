---
title: "vue/no-use-v-if-with-v-for"
description: "Proibir `v-if` no mesmo elemento que `v-for`."
---

# `vue/no-use-v-if-with-v-for`

Proibir `v-if` no mesmo elemento que `v-for`.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | `essential`, `happy-path`, `nuxt`, `ecosystem`, `opinionated` | Não | [Opções das regras](/rules/options.md) |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

## Incorreto

O mesmo elemento combina v-if e v-for. No Vue 3, v-if é avaliado primeiro e não pode acessar a variável do laço nesse elemento.

```vue annotate="remove:2,3,4"
<template>
  <li v-for="item in items" v-if="showAll" :key="item.id">
    {{ item.name }}
  </li>
</template>
```

## Correto

O template externo contém v-for. O elemento filho pode usar item em seu v-if sem alterar as opções do linter.

```vue annotate="add:2,3,4"
<template>
  <template v-for="item in items" :key="item.id">
    <li v-if="item.visible">{{ item.name }}</li>
  </template>
</template>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/no-use-v-if-with-v-for": "warn"
    }
  },
});
```

Depois, execute `vp run lint`.

## Páginas relacionadas

- [Regras Vue](../vue.md)
- [Opções das regras](/rules/options.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_use_v_if_with_v_for.rs)
