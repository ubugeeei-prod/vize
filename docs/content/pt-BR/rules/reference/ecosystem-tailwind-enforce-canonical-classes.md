---
title: "ecosystem/tailwind-enforce-canonical-classes"
description: "Exigir a grafia canônica das classes do Tailwind CSS."
---

# `ecosystem/tailwind-enforce-canonical-classes`

Exigir a grafia canônica das classes do Tailwind CSS.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Sim | Nenhuma |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

## Incorreto

p-[16px] escreve um valor do tema como valor arbitrário.

```vue annotate="remove:2"
<template>
  <div class="flex p-[16px]">Tailwind</div>
</template>
```

## Correto

p-4 é a grafia do Tailwind para o mesmo padding.

```vue annotate="add:2"
<template>
  <div class="flex p-4">Tailwind</div>
</template>
```

## Configuração (Vite+)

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

Depois, execute `vp run lint`.

## Páginas relacionadas

- [Regras do ecossistema e Nuxt](../ecosystem.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/enforce_canonical_classes.rs)
