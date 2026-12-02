---
title: "ecosystem/tailwind-no-unnecessary-whitespace"
description: "Proibir espaços desnecessários nas listas de classes do Tailwind CSS."
---

# `ecosystem/tailwind-no-unnecessary-whitespace`

Proibir espaços desnecessários nas listas de classes do Tailwind CSS.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Sim | Nenhuma |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

## Incorreto

O valor de class começa e termina com espaço e separa duas classes com dois espaços.

```vue annotate="remove:2"
<template>
  <div class=" flex  items-center ">Tailwind</div>
</template>
```

## Correto

Um único espaço separa as classes, sem espaço no início nem no fim do valor.

```vue annotate="add:2"
<template>
  <div class="flex items-center">Tailwind</div>
</template>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-unnecessary-whitespace": "warn"
    }
  },
});
```

Depois, execute `vp run lint`.

## Páginas relacionadas

- [Regras do ecossistema e Nuxt](../ecosystem.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_unnecessary_whitespace.rs)
