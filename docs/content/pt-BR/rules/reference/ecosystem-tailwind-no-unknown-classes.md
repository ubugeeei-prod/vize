---
title: "ecosystem/tailwind-no-unknown-classes"
description: "Proibir classes que o Tailwind CSS não gera."
---

# `ecosystem/tailwind-no-unknown-classes`

Proibir classes que o Tailwind CSS não gera.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Não | [Opções das regras](/rules/options.md) |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

## Incorreto

rounded-wer é um erro de digitação para o qual o Tailwind não gera CSS.

```vue annotate="remove:2"
<template>
  <div class="flex rounded-wer">Tailwind</div>
</template>
```

## Correto

rounded-lg é uma classe que o sistema de design do Tailwind gera.

```vue annotate="add:2"
<template>
  <div class="flex rounded-lg">Tailwind</div>
</template>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-unknown-classes": "warn"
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
- [Opções das regras](/rules/options.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_unknown_classes.rs)
