---
title: "ecosystem/tailwind-enforce-consistent-class-order"
description: "Exigir a ordem de classes do próprio Tailwind CSS."
---

# `ecosystem/tailwind-enforce-consistent-class-order`

Exigir a ordem de classes do próprio Tailwind CSS.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Sim | Nenhuma |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

## Incorreto

text-sm, p-4 e flex não estão na ordem do Tailwind.

```vue annotate="remove:2"
<template>
  <div class="text-sm p-4 flex">Tailwind</div>
</template>
```

## Correto

flex, p-4 e text-sm seguem a ordem do Tailwind.

```vue annotate="add:2"
<template>
  <div class="flex p-4 text-sm">Tailwind</div>
</template>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-enforce-consistent-class-order": "warn"
    },
    "tailwind": {
      "entry": "./src/app.css"
    }
  },
});
```

Depois, execute `vp run lint`.

## Páginas relacionadas

- [Regras do ecossistema e Nuxt](../ecosystem.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_consistent_class_order.rs)
