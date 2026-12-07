---
title: Benchmarks
description: "Veja em quais tarefas o Vize economiza tempo e em quais ainda demora mais. Os dados vêm de cargas sintéticas; sua aplicação pode ter resultados diferentes."
---

<!-- Reviewed translation; source: benchmarks.md; scope: complete document -->

# Benchmarks

<!-- Generated from benchmark JSON. Do not edit numbers by hand. -->

Veja em quais tarefas o Vize economiza tempo e em quais ainda demora mais. Os dados vêm de cargas sintéticas; sua aplicação pode ter resultados diferentes.

## Linux: cadeia completa

<a id="sfc-compile"></a>

Compilado a partir do commit registrado. A versão informada pela própria compilação é `vize 0.474.0-dev`.

**Medição:** 2026-12-07T04:58:47.025Z · **Ambiente:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Medições / aquecimentos:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Compilação, lint e formatação usam as configurações registradas de uma thread. O lint compara a API ESLint Vue recommended ao CLI Vize ecosystem, com as exclusões de regras registradas; regras e limites de inicialização diferem. Builds mantêm a configuração medida: o Vite pré-compila toda a entrada em um lote, em vez dos blocos padrão. O snapshot completo preserva as medições paralelas e todas as configurações. A compilação portável usa um loop sequencial de uma thread para ambas as ferramentas.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-pt-BR-light.svg" alt="Vize vs. ferramentas atuais" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-pt-BR-dark.svg" alt="Vize vs. ferramentas atuais" width="720">
</p>

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação        |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | ----------------- |
| Compilação SFC                                                     | 15,000   | @vue/compiler-sfc (1T) | 15.96s    | 3.34s   | 4.8× mais rápido  |
| Compilação de SFC grande                                           | 1        | @vue/compiler-sfc (1T) | 174.7ms   | 35.1ms  | 5.0× mais rápido  |
| Tipos em SFC grande                                                | 1        | vue-tsc                | 2.90s     | 435.2ms | 6.7× mais rápido  |
| Lint                                                               | 15,000   | eslint-plugin-vue (1T) | 97.09s    | 6.30s   | 15.4× mais rápido |
| Formatação                                                         | 15,000   | Prettier CLI           | 145.89s   | 4.05s   | 36.0× mais rápido |
| Verificação de tipos (tsrs --fast + Vize Content Mapper)           | 500      | vue-tsc                | 8.08s     | 227.3ms | 35.6× mais rápido |
| Build Vite                                                         | 1,000    | @vitejs/plugin-vue     | 1.33s     | 492.0ms | 2.7× mais rápido  |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 103.7ms   | 111.8ms | 1.1× mais lento   |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 898.7ms   | 478.7ms | 1.9× mais rápido  |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 643.1ms   | 319.7ms | 2.0× mais rápido  |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 6.3ms     | 24.6ms  | 3.9× mais lento   |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 3.9ms     | 2.5ms   | 1.6× mais rápido  |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 3.4ms     | 26.5ms  | 7.7× mais lento   |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 1.00s     | 449.8ms | 2.2× mais rápido  |
| Build Nuxt                                                         | 500      | Nuxt default compiler  | 3.64s     | 3.17s   | 1.1× mais rápido  |
| Musea                                                              | 240      | —                      | n/a       | 113.7ms | indisponível      |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-pt-BR-light.svg" alt="Todas as etapas medidas, incluindo as mais lentas. Cada linha usa a ferramenta mais lenta como escala." width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-pt-BR-dark.svg" alt="Todas as etapas medidas, incluindo as mais lentas. Cada linha usa a ferramenta mais lenta como escala." width="720">
</p>

Cada razão é o tempo da ferramenta existente dividido pelo tempo do Vize. Todas as tarefas medidas aparecem, inclusive aquelas em que o Vize foi mais lento. O snapshot completo também inclui comparadores rejeitados e etapas do Musea, sem ferramenta equivalente.

As razões da verificação de tipos comparam Vize e vue-tsc, o verificador que os projetos Vue usam hoje. O vue-tsc executa o compilador TypeScript em JavaScript enquanto o Vize executa o tsgo nativo, portanto a razão cobre toda a cadeia de ferramentas e não apenas a camada Vue; as tabelas por classe de motor do instantâneo completo classificam ferramentas do mesmo motor entre si para isolar essa camada. Cada execução cronometrada valida o trabalho de diagnóstico, mas a cobertura varia entre ferramentas. Essas razões não demonstram precisão equivalente nem uma melhoria sobre uma versão anterior do Vize. Comparadores rejeitados não recebem tempo publicado nem classificação.

[Metodologia, variantes e amostras brutas](./architecture/performance-blacksmith.md)

## Verificação de tipos · 500 SFC

Todas as linhas usam os mesmos SFCs gerados, templates estritos e controles de erros inseridos. Cada configuração mantém sua política de workers; larguras e --fast aparecem separadamente. CPU inclui descendentes encerrados; RSS é o pico do maior processo individual, não a memória total da árvore. Cada execução de Vize check inicia com cache da aplicação vazio; o cache do SO permanece aquecido. Os diagnósticos diferem entre algumas linhas; a razão de velocidade é publicada apenas entre linhas com os mesmos diagnósticos.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-pt-BR-light.svg" alt="Verificação de tipos · 500 SFCs" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-pt-BR-dark.svg" alt="Verificação de tipos · 500 SFCs" width="720">
</p>

| Comando / mapper                   | Configuração                     | Tempo p50 | CPU p50 | Pico RSS p50 | Diagnósticos |
| ---------------------------------- | -------------------------------- | --------- | ------- | ------------ | ------------ |
| vue-tsc                            | default                          | 8.08s     | 12.33s  | 1372 MiB     | 0            |
| Vize check (1T)                    | --servers 1, RAYON_NUM_THREADS=1 | 649.5ms   | 3.36s   | 627 MiB      | 0            |
| Vize check (max)                   | auto servers                     | 528.6ms   | 4.46s   | 152 MiB      | 0            |
| Vize check (--checkers 4)          | --checkers 4                     | 492.5ms   | 6.82s   | 199 MiB      | 0            |
| Vize check (--checkers 8)          | --checkers 8                     | 495.7ms   | 6.83s   | 311 MiB      | 0            |
| Vize check (--checkers 16)         | --checkers 16                    | 508.3ms   | 6.92s   | 551 MiB      | 0            |
| Vize check (--checkers 32)         | --checkers 32                    | 520.4ms   | 7.07s   | 997 MiB      | 0            |
| tsgo + Vize mapper                 | default                          | 271.1ms   | 1.86s   | 227 MiB      | 0            |
| tsgo + Vize mapper (--checkers 4)  | --checkers 4                     | 273.1ms   | 1.85s   | 237 MiB      | 0            |
| tsgo + Vize mapper (--checkers 8)  | --checkers 8                     | 255.5ms   | 1.80s   | 237 MiB      | 0            |
| tsgo + Vize mapper (--checkers 16) | --checkers 16                    | 253.7ms   | 2.04s   | 253 MiB      | 0            |
| tsgo + Vize mapper (--checkers 32) | --checkers 32                    | 251.5ms   | 2.09s   | 273 MiB      | 0            |
| tsgo + Vue mapper                  | default                          | 3.07s     | 6.89s   | 557 MiB      | 55           |
| tsgo + Vue mapper (--checkers 4)   | --checkers 4                     | 3.09s     | 6.88s   | 559 MiB      | 55           |
| tsgo + Vue mapper (--checkers 8)   | --checkers 8                     | 2.95s     | 7.13s   | 561 MiB      | 55           |
| tsgo + Vue mapper (--checkers 16)  | --checkers 16                    | 2.95s     | 7.75s   | 557 MiB      | 55           |
| tsgo + Vue mapper (--checkers 32)  | --checkers 32                    | 2.91s     | 9.15s   | 603 MiB      | 55           |
| tsrs + Vize mapper                 | default                          | 239.9ms   | 750.0ms | 172 MiB      | 0            |
| tsrs + Vize mapper (--fast)        | --fast                           | 227.3ms   | 800.0ms | 177 MiB      | 0            |
| tsrs + Vue mapper                  | default                          | 2.94s     | 4.73s   | 558 MiB      | 55           |
| tsrs + Vue mapper (--fast)         | --fast                           | 2.86s     | 5.06s   | 564 MiB      | 55           |

tsgo: `Version 7.1.1-rc` · tsrs: `Version 7.1.1-rc (tsrs 7.1.0-rc.1, microsoft/TypeScript@752806420946)` · @vue/content-mapper: `4.0.0-alpha.8` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[Versões exatas dos pacotes](https://github.com/ubugeeei-prod/vize/tree/65fe556597cd4335c6e915e5daa1b80f52632edf/tools/benchmarks) · [Metodologia, variantes e amostras brutas](./architecture/performance-blacksmith.md)

## Versão pública no npm: cargas portáveis: Linux · 0.857.0

**Medição:** 2026-12-07T04:47:44.234Z · **Ambiente:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Medições / aquecimentos:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**Versões exatas dos pacotes:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Lockfile npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação       |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | ---------------- |
| Compilação SFC                                                     | 1,000    | @vue/compiler-sfc (1T) | 58.0ms    | 22.1ms  | 2.6× mais rápido |
| Vite build                                                         | 1,000    | @vitejs/plugin-vue     | 295.3ms   | 162.0ms | 1.8× mais rápido |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 106.9ms   | 110.4ms | 1.03× mais lento |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 860.0ms   | 425.1ms | 2.0× mais rápido |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 590.4ms   | 283.7ms | 2.1× mais rápido |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 9.2ms     | 9.9ms   | 1.1× mais lento  |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 3.6ms     | 2.2ms   | 1.7× mais rápido |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 3.5ms     | 22.9ms  | 6.5× mais lento  |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 978.4ms   | 423.7ms | 2.3× mais rápido |

## Versão pública no npm: cargas portáveis: macOS · 0.857.0

**Medição:** 2026-12-07T04:48:17.612Z · **Ambiente:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **Medições / aquecimentos:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**Versões exatas dos pacotes:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Lockfile npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação       |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | ---------------- |
| Compilação SFC                                                     | 1,000    | @vue/compiler-sfc (1T) | 41.5ms    | 17.4ms  | 2.4× mais rápido |
| Vite build                                                         | 1,000    | @vitejs/plugin-vue     | 208.3ms   | 175.9ms | 1.2× mais rápido |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 61.1ms    | 68.2ms  | 1.1× mais lento  |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 602.9ms   | 397.3ms | 1.5× mais rápido |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 383.2ms   | 275.4ms | 1.4× mais rápido |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 0.8ms     | 3.8ms   | 4.6× mais lento  |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 9.8ms     | 6.1ms   | 1.6× mais rápido |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 9.3ms     | 49.0ms  | 5.3× mais lento  |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 600.7ms   | 416.2ms | 1.4× mais rápido |

## Versão pública no npm: cargas portáveis: Windows · 0.857.0

**Medição:** 2026-12-07T04:48:55.514Z · **Ambiente:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **Medições / aquecimentos:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**Versões exatas dos pacotes:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Lockfile npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação       |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | ---------------- |
| Compilação SFC                                                     | 1,000    | @vue/compiler-sfc (1T) | 139.8ms   | 25.9ms  | 5.4× mais rápido |
| Vite build                                                         | 1,000    | @vitejs/plugin-vue     | 620.9ms   | 352.4ms | 1.8× mais rápido |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 105.7ms   | 90.1ms  | 1.2× mais rápido |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 1.21s     | 677.4ms | 1.8× mais rápido |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 839.0ms   | 386.2ms | 2.2× mais rápido |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 17.9ms    | 23.5ms  | 1.3× mais lento  |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 5.3ms     | 2.7ms   | 1.9× mais rápido |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 3.6ms     | 30.5ms  | 8.5× mais lento  |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 1.35s     | 536.0ms | 2.5× mais rápido |

## Como ler os resultados

A suíte completa roda no Linux. macOS e Windows executam apenas as cargas portáveis de compilação, build do Vite e servidor de desenvolvimento, com os pacotes da versão indicada instalados pelo registro público do npm. Compare ferramentas na mesma linha, sem comparar diretamente tempos entre ambientes, versões ou tarefas.

Cada servidor inicia em um processo separado com caches vazios. As requisições seguem os imports SFC transformados, incluindo as URLs ?vue&vize do Vize. Edições de componentes, de tipos compartilhados e suas restaurações precisam produzir saídas client e SSR atualizadas antes de aceitar os tempos. O tempo dos hooks e o de servir as saídas medem partes distintas da edição, não a latência HMR vista no navegador.

[Metodologia, variantes e amostras brutas](./architecture/performance-blacksmith.md)
