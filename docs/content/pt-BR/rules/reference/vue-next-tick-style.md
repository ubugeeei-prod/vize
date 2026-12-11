---
title: "vue/next-tick-style"
description: "Exige o estilo Promise no uso de nextTick."
---

# `vue/next-tick-style`

Exige o estilo Promise no uso de nextTick.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | Nenhuma | Não | Nenhuma |

Aplicável a: Templates e blocos de SFC Vue, com o contexto do script quando exigido pela regra.

## Incorreto

Um callback é passado a `nextTick`.

```vue annotate="remove:3"
<script setup>
import { nextTick } from "vue"
nextTick(() => focusInput())
</script>
<template />
```

## Correto

O código aguarda a Promise antes de continuar.

```vue annotate="add:3,4"
<script setup>
import { nextTick } from "vue"
await nextTick()
focusInput()
</script>
<template />
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/next-tick-style": "warn"
    }
  },
});
```

Depois, execute `vp run lint`.

## Diferenças em relação ao eslint-plugin-vue

O Vize reporta mais. Ele verifica todos os blocos de script, inclusive `<script setup>` e chamadas fora de uma definição de componente, e também `nextTick` em um import de namespace de `vue`; o eslint-plugin-vue verifica apenas as chamadas dentro de um objeto de opções de componente. O Vize também reporta chamadas que chegam ao import em tempo de execução e que a análise de escopo do eslint-plugin-vue esconde: o valor padrão de um parâmetro ou o discriminante de um `switch` quando o corpo declara o mesmo nome, um nome compartilhado apenas com um alias de tipo, uma interface ou um parâmetro de tipo, e `import { "nextTick" as tick }`. Ele também enxerga através de wrappers TypeScript em volta do callee, como `(nextTick as any)(cb)`, e reporta `nextTick()[then](done)`, em que `then` é uma variável. O Vize reporta menos em três casos: um callee computado, como `this[$nextTick](cb)` ou `Vue[nextTick](cb)`, um import somente de tipo, e uma Promise aguardada ou encadeada por meio de uma chamada opcional, um wrapper TypeScript ou `["then"]`, como `await nextTick?.()` ou `(nextTick() as Promise<void>).then(done)`. O eslint-plugin-vue corrige automaticamente as chamadas reportadas; o Vize reporta sem correção.

## Páginas relacionadas

- [Regras Vue](../vue.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/compatibility_sfc/next_tick_style.rs)
