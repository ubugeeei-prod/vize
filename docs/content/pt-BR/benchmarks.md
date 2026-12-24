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

**Medição:** 2026-12-24T04:23:48.540Z · **Ambiente:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Medições / aquecimentos:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/51506495382) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/8465548a486ad6fdee1bf53b596616346b893600) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Compilação, lint e formatação usam as configurações registradas de uma thread. O lint compara a API ESLint Vue recommended ao CLI Vize ecosystem, com as exclusões de regras registradas; regras e limites de inicialização diferem. Builds mantêm a configuração medida: o Vite pré-compila toda a entrada em um lote, em vez dos blocos padrão. O snapshot completo preserva as medições paralelas e todas as configurações. A compilação portável usa um loop sequencial de uma thread para ambas as ferramentas.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-pt-BR-light.svg" alt="Vize vs. ferramentas atuais" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-pt-BR-dark.svg" alt="Vize vs. ferramentas atuais" width="720">
</p>

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação         |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | ------------------ |
| Compilação SFC                                                     | 15,000   | @vue/compiler-sfc (1T) | 17.52s    | 3.41s   | 5.1× mais rápido   |
| Compilação de SFC grande                                           | 1        | @vue/compiler-sfc (1T) | 195.7ms   | 33.8ms  | 5.8× mais rápido   |
| Tipos em SFC grande                                                | 1        | vue-tsc                | 3.34s     | 489.2ms | 6.8× mais rápido   |
| Lint                                                               | 15,000   | eslint-plugin-vue (1T) | 109.34s   | 5.32s   | 20.6× mais rápido  |
| Formatação                                                         | 15,000   | Prettier CLI           | 159.07s   | 4.33s   | 36.7× mais rápido  |
| Verificação de tipos (tsc 7 + Vize mapper)                         | 15,000   | vue-tsc                | 261.99s   | 2.55s   | 102.8× mais rápido |
| Build Vite                                                         | 5,000    | @vitejs/plugin-vue     | 7.45s     | 3.56s   | 2.1× mais rápido   |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 99.4ms    | 108.9ms | 1.1× mais lento    |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 958.9ms   | 524.9ms | 1.8× mais rápido   |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 696.2ms   | 374.5ms | 1.9× mais rápido   |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 9.8ms     | 26.9ms  | 2.8× mais lento    |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 4.1ms     | 2.5ms   | 1.6× mais rápido   |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 3.8ms     | 31.1ms  | 8.1× mais lento    |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 1.12s     | 515.8ms | 2.2× mais rápido   |
| Build Nuxt                                                         | 2,000    | Nuxt default compiler  | 8.83s     | 7.28s   | 1.2× mais rápido   |
| Musea                                                              | 240      | —                      | n/a       | 127.1ms | indisponível       |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-pt-BR-light.svg" alt="Cada etapa tem sua escala de tempo. Compare apenas as barras da mesma etapa." width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-pt-BR-dark.svg" alt="Cada etapa tem sua escala de tempo. Compare apenas as barras da mesma etapa." width="720">
</p>

Cada razão é o tempo da ferramenta existente dividido pelo tempo do Vize. Todas as tarefas medidas aparecem, inclusive aquelas em que o Vize foi mais lento. O snapshot completo também inclui comparadores rejeitados e etapas do Musea, sem ferramenta equivalente.

As razões da verificação de tipos comparam Vize e vue-tsc, o verificador que os projetos Vue usam hoje. O vue-tsc executa o compilador TypeScript em JavaScript enquanto o Vize executa o tsgo nativo, portanto a razão cobre toda a cadeia de ferramentas e não apenas a camada Vue; as tabelas por classe de motor do instantâneo completo classificam ferramentas do mesmo motor entre si para isolar essa camada. Cada execução cronometrada valida o trabalho de diagnóstico, mas a cobertura varia entre ferramentas. Essas razões não demonstram precisão equivalente nem uma melhoria sobre uma versão anterior do Vize. Comparadores rejeitados não recebem tempo publicado nem classificação.

[Metodologia, variantes e amostras brutas](./architecture/performance-blacksmith.md)

## Verificação de tipos · 15,000 SFC

Todas as linhas usam os mesmos SFCs gerados, templates estritos e controles de erros inseridos. Cada configuração mantém sua política de workers; larguras e --fast aparecem separadamente. CPU inclui descendentes encerrados; RSS é o pico do maior processo individual, não a memória total da árvore. Cada execução de Vize check inicia com cache da aplicação vazio; o cache do SO permanece aquecido. Todas as linhas relatam os mesmos 0 diagnósticos e o mesmo código de saída, então os tempos comparam o mesmo trabalho de verificação. O vue-tsc esgota o heap padrão do Node neste corpus, então todo processo Node do job de verificação de tipos rodou com `NODE_OPTIONS=--max-old-space-size=65536`; verificadores nativos não são afetados.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-pt-BR-light.svg" alt="Verificação de tipos · 15,000 SFCs" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-pt-BR-dark.svg" alt="Verificação de tipos · 15,000 SFCs" width="720">
</p>

| Comando / mapper            | Configuração                     | Tempo p50 | CPU p50 | Pico RSS p50 | Diagnósticos |
| --------------------------- | -------------------------------- | --------- | ------- | ------------ | ------------ |
| vue-tsc                     | default                          | 261.99s   | 404.54s | 25924 MiB    | 0            |
| Vize check (1T)             | --servers 1, RAYON_NUM_THREADS=1 | 12.22s    | 85.44s  | 12174 MiB    | 0            |
| Vize check (max)            | auto servers                     | 8.07s     | 82.59s  | 12363 MiB    | 0            |
| tsc 7 + Vize mapper         | default                          | 2.55s     | 42.01s  | 4555 MiB     | 0            |
| tsc 7 + Vue mapper          | default                          | 65.94s    | 188.17s | 14371 MiB    | 0            |
| bun check + Vize mapper     | default                          | 3.13s     | 19.51s  | 2243 MiB     | 0            |
| bun check + Vue mapper      | default                          | 55.08s    | 122.78s | 5267 MiB     | 0            |
| tsrs + Vize mapper          | default                          | 1.77s     | 14.84s  | 2465 MiB     | 0            |
| tsrs + Vize mapper (--fast) | --fast                           | 1.73s     | 15.34s  | 2479 MiB     | 0            |
| tsrs + Vue mapper           | default                          | 58.53s    | 95.76s  | 7371 MiB     | 0            |
| tsrs + Vue mapper (--fast)  | --fast                           | 55.44s    | 98.72s  | 7462 MiB     | 0            |

tsc 7: `Version 7.1.2` · bun: `1.5.0` · tsrs: `Version 7.1.2 (tsrs 7.1.0, microsoft/TypeScript@715a8bf8d11b)` · @vue/content-mapper: `4.0.0-alpha.17` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[Versões exatas dos pacotes](https://github.com/ubugeeei-prod/vize/tree/8465548a486ad6fdee1bf53b596616346b893600/tools/benchmarks) · [Metodologia, variantes e amostras brutas](./architecture/performance-blacksmith.md)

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
