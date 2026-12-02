---
title: "ecosystem/tailwind-no-duplicate-classes"
description: "Proibir classes duplicadas nas listas de classes do Tailwind CSS."
---

# `ecosystem/tailwind-no-duplicate-classes`

Proibir classes duplicadas nas listas de classes do Tailwind CSS.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Sim | Nenhuma |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

## Incorreto

A lista passada para cn() repete a classe flex.

```vue annotate="remove:2"
<template>
  <div :class="cn('flex p-2 flex', active && 'font-bold')">Tailwind</div>
</template>
```

## Correto

Cada classe aparece uma única vez na lista.

```vue annotate="add:2"
<template>
  <div :class="cn('flex p-2', active && 'font-bold')">Tailwind</div>
</template>
```

## Configuração (Vite+)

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

Depois, execute `vp run lint`.

## Páginas relacionadas

- [Regras do ecossistema e Nuxt](../ecosystem.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_duplicate_classes.rs)
