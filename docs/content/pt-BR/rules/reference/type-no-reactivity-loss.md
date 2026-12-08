---
title: "type/no-reactivity-loss"
description: "Proibir cópias estáticas simples de valores reativos em atribuições e chamadas."
---

# `type/no-reactivity-loss`

Proibir cópias estáticas simples de valores reativos em atribuições e chamadas.

| Severidade padrão | Predefinições | Correção automática | Opções |
| --- | --- | --- | --- |
| `warning` | `nuxt`, `opinionated` | Não | Nenhuma |

Aplicável a: Informações de tipos em scripts e templates de SFCs Vue e arquivos TypeScript independentes (.ts, .mts, .cts, .tsx); arquivos de declaração e JavaScript independente não são verificados.

Esta regra lê informações de tipo do seu projeto TypeScript (`tsconfig.json`), por isso a configuração define `typeAware: true`. `typeAware` sozinho não ativa regras opcionais.

## Incorreto

`const count = state.count` obtém uma cópia numérica simples da propriedade reativa, então atualizações posteriores de `state.count` não se refletem nessa variável.

```vue annotate="remove:2,4"
<script setup lang="ts">
import { reactive } from "vue";
const state = reactive({ count: 0 });
const count = state.count;
</script>
```

## Correto

`toRef(state, "count")` mantém `count` vinculado à propriedade reativa original em vez de copiar seu valor primitivo atual.

```vue annotate="add:2,4"
<script setup lang="ts">
import { reactive, toRef } from "vue";
const state = reactive({ count: 0 });
const count = toRef(state, "count");
</script>
```

## Configuração (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "type/no-reactivity-loss": "warn"
    },
    "typeAware": true
  },
});
```

Depois, execute `vp run lint`.

## Páginas relacionadas

- [Regras de tipo e script](../type-and-script.md)
- [Todas as regras](../all.md)
- [Código-fonte](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/opinionated/type_aware/no_reactivity_loss.rs)
