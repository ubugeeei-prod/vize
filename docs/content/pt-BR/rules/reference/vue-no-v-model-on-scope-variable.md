---
title: "vue/no-v-model-on-scope-variable"
description: "Proibir `v-model` em uma variável de `v-for` ou `v-slot`."
---

# `vue/no-v-model-on-scope-variable`

Proibir `v-model` em uma variável de `v-for` ou `v-slot`.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `error` | Nenhuma | Não | Nenhuma |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

Esta regra opcional reporta um `v-model` cujo alvo inteiro é uma variável de `v-for` ou uma prop de slot, também dentro de parênteses ou de uma asserção TypeScript. O compilador do Vue rejeita o mesmo template. Um membro como `item.name` é gravável e não é verificado. Não há correção automática.

## Incorreto

`item` é um parâmetro da função de laço gerada, então atribuir a ele não atualiza `items`.

```vue annotate="remove:1"
<template><input v-for="item in items" :key="item" v-model="item" /></template>
```

## Correto

`items[index]` grava na entrada da lista de origem.

```vue annotate="add:1"
<template><input v-for="(item, index) in items" :key="index" v-model="items[index]" /></template>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/no-v-model-on-scope-variable": "error"
    }
  },
});
```

Depois, execute `vp run lint`.

## Páginas relacionadas

- [Regras Vue](../vue.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_v_model_on_scope_variable.rs)
