---
title: "ecosystem/tailwind-no-deprecated-classes"
description: "Proibir nomes de classes do Tailwind CSS substituídos pelo Tailwind v4."
---

# `ecosystem/tailwind-no-deprecated-classes`

Proibir nomes de classes do Tailwind CSS substituídos pelo Tailwind v4.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Sim | Nenhuma |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

## Incorreto

flex-grow é o nome antigo que o Tailwind v4 substituiu por grow.

```vue annotate="remove:2"
<template>
  <div class="flex flex-grow">Tailwind</div>
</template>
```

## Correto

grow é o nome atual para o mesmo CSS.

```vue annotate="add:2"
<template>
  <div class="flex grow">Tailwind</div>
</template>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-deprecated-classes": "warn"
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
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_deprecated_classes.rs)
