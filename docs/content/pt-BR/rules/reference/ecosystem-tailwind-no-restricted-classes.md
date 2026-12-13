---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Proibir classes do Tailwind CSS que correspondam aos padrões configurados."
---

# `ecosystem/tailwind-no-restricted-classes`

Proibir classes do Tailwind CSS que correspondam aos padrões configurados.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Não | [Opções das regras](/rules/options.md) |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

Se o projeto já tiver um script `lint`, use `vp run vize:lint` no lugar de `vp run lint`.

## Incorreto

A classe text-red-500 corresponde ao padrão restrito.

```vue annotate="remove:2"
<template>
  <div class="flex text-red-500">Notice</div>
</template>
```

## Correto

A classe text-current é permitida.

```vue annotate="add:2"
<template>
  <div class="flex text-current">Notice</div>
</template>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-restricted-classes": "warn"
    },
    "ruleOptions": {
      "ecosystem/tailwind-no-restricted-classes": {
        "restrict": [
          {
            "pattern": "^text-red-500$"
          }
        ]
      }
    }
  },
});
```

Depois, execute `vp run lint`.

## Páginas relacionadas

- [Regras do ecossistema e Nuxt](../ecosystem.md)
- [Opções das regras](/rules/options.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
