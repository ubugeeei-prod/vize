---
title: "ecosystem/tailwind-no-conflicting-classes"
description: "Proibir classes do Tailwind CSS que se sobrescrevem na mesma lista."
---

# `ecosystem/tailwind-no-conflicting-classes`

Proibir classes do Tailwind CSS que se sobrescrevem na mesma lista.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Não | Nenhuma |

Aplicável a: Templates de SFC Vue e chamadas de helpers de classes configurados em módulos JavaScript/TypeScript independentes, usando a entrada CSS Tailwind v4 do projeto.

A mesma regra opcional verifica helpers configurados em JavaScript e TypeScript independentes. Com `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` gera um diagnóstico no `p-4` original. Instale o Tailwind v4 do projeto e execute `vize lint App.vue badge.ts`. Chamadas com outros nomes, argumentos independentes e ramos condicionais permanecem separados; strings com escapes e classes parciais em interpolações são ignoradas. As opções sozinhas não ativam a regra, e nenhuma edição automática é feita.

## Incorreto

O p-4 posterior sobrescreve p-2, porque ambos definem padding.

```vue annotate="remove:2"
<template>
  <div class="p-2 text-sm p-4">Tailwind</div>
</template>
```

## Correto

Resta uma única classe de padding, junto com a classe de tamanho de fonte.

```vue annotate="add:2"
<template>
  <div class="p-4 text-sm">Tailwind</div>
</template>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "ecosystem/tailwind-no-conflicting-classes": "warn"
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
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_conflicting_classes.rs)
