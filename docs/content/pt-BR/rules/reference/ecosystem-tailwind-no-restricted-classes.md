---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Proíbe nomes e padrões de classes restritos pelo projeto."
---

# `ecosystem/tailwind-no-restricted-classes`

Proíbe nomes e padrões de classes restritos pelo projeto.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Não | [Opções das regras](/rules/options.md) |

Aplicável a: Modelos de SFC Vue e chamadas de funções configuradas em módulos JavaScript/TypeScript independentes.

`linter.tailwind.callees` seleciona funções como `cn`. Chamadas não configuradas e classes permitidas são ignoradas. Não exige uma entrada CSS do Tailwind e não oferece correção automática.

## Incorreto

As duas ocorrências de text-red-500 correspondem ao padrão restrito do projeto.

```vue annotate="remove:2,3"
<template>
  <div class="text-red-500" />
  <div :class="active ? 'text-red-500' : 'text-current'" />
</template>
```

## Correto

A mesma política de classes do projeto permite text-current.

```vue annotate="add:2,3"
<template>
  <div class="text-current" />
  <div :class="active ? 'text-current' : 'text-current'" />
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
            "pattern": "^text-red-500$",
            "message": "Use a semantic color."
          }
        ]
      }
    },
    "tailwind": {
      "callees": [
        "cn"
      ]
    }
  },
});
```

Execute a tarefa gerada: `vp run lint`, ou `vp run vize:lint` quando `package.json` já tem um script `lint`. Se esse nome já é um script de `package.json` ou uma entrada de `run.tasks`, escolha um nome ainda não utilizado com `options.tasks` no segundo argumento de `defineConfig`, por exemplo `{ tasks: { lint: 'vize-lint' } }`, e execute `vp run vize-lint`.

## Páginas relacionadas

- [Regras do ecossistema e Nuxt](../ecosystem.md)
- [Opções das regras](/rules/options.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
