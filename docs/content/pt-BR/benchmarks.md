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

**Medição:** 2026-12-02T06:51:16.091Z · **Ambiente:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Medições / aquecimentos:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46826004440) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Compilação, lint e formatação usam as configurações registradas de uma thread. O lint compara a API ESLint Vue recommended ao CLI Vize ecosystem, com as exclusões de regras registradas; regras e limites de inicialização diferem. Builds mantêm a configuração medida: o Vite pré-compila toda a entrada em um lote, em vez dos blocos padrão. O snapshot completo preserva as medições paralelas e todas as configurações. A compilação portável usa um loop sequencial de uma thread para ambas as ferramentas.

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação                                                      |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | --------------------------------------------------------------- |
| Compilação SFC                                                     | 15,000   | @vue/compiler-sfc (1T) | 15.78s    | 3.22s   | 4.9× mais rápido                                                |
| Compilação de SFC grande                                           | 1        | @vue/compiler-sfc (1T) | 173.8ms   | 34.0ms  | 5.1× mais rápido                                                |
| Tipos em SFC grande                                                | 1        | vue-tsc                | 2.75s     | 429.1ms | 6.4× mais rápido                                                |
| Lint                                                               | 15,000   | eslint-plugin-vue (1T) | 96.52s    | 6.17s   | 15.6× mais rápido                                               |
| Formatação                                                         | 15,000   | Prettier CLI           | 140.11s   | 3.94s   | 35.6× mais rápido                                               |
| Verificação de tipos                                               | 500      | vue-tsc                | 7.20s     | 498.5ms | Diagnósticos diferentes; sem comparação (450 vs 0 diagnósticos) |
| Build Vite                                                         | 1,000    | @vitejs/plugin-vue     | 1.27s     | 473.3ms | 2.7× mais rápido                                                |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 115.4ms   | 101.6ms | 1.1× mais rápido                                                |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 879.4ms   | 438.2ms | 2.0× mais rápido                                                |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 619.1ms   | 317.4ms | 2.0× mais rápido                                                |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 6.5ms     | 33.3ms  | 5.1× mais lento                                                 |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 4.3ms     | 2.7ms   | 1.6× mais rápido                                                |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 3.5ms     | 26.0ms  | 7.4× mais lento                                                 |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 977.7ms   | 444.9ms | 2.2× mais rápido                                                |
| Build Nuxt                                                         | 500      | Nuxt default compiler  | 3.54s     | 3.11s   | 1.1× mais rápido                                                |
| Musea                                                              | 240      | —                      | n/a       | 119.8ms | indisponível                                                    |

**Type check: Diagnósticos diferentes; sem comparação.** Os valores indicam diagnósticos / código de saída. Os tempos são preservados sem razão de velocidade ou classificação, pois os diagnósticos diferem até no mesmo mecanismo. Os testes com erros injetados não demonstram verificação equivalente.

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

Cada razão é o tempo da ferramenta existente dividido pelo tempo do Vize. Todas as tarefas medidas aparecem, inclusive aquelas em que o Vize foi mais lento. O snapshot completo também inclui comparadores rejeitados e etapas do Musea, sem ferramenta equivalente.

As razões da verificação de tipos comparam Vize e vue-tsc, o verificador que os projetos Vue usam hoje. O vue-tsc executa o compilador TypeScript em JavaScript enquanto o Vize executa o tsgo nativo, portanto a razão cobre toda a cadeia de ferramentas e não apenas a camada Vue; as tabelas por classe de motor do instantâneo completo classificam ferramentas do mesmo motor entre si para isolar essa camada. Cada execução cronometrada valida o trabalho de diagnóstico, mas a cobertura varia entre ferramentas. Essas razões não demonstram precisão equivalente nem uma melhoria sobre uma versão anterior do Vize. Comparadores rejeitados não recebem tempo publicado nem classificação.

[Metodologia, variantes e amostras brutas](./architecture/performance-blacksmith.md)

## Verificação de tipos · 500 SFC

Todas as linhas usam os mesmos SFCs gerados, templates estritos e controles de erros inseridos. Cada configuração mantém sua política de workers; larguras e --fast aparecem separadamente. Os diagnósticos diferem entre mappers, portanto os tempos não estabelecem uma classificação. CPU inclui descendentes encerrados; RSS é o pico do maior processo individual, não a memória total da árvore. Cada execução de Vize check inicia com cache da aplicação vazio; o cache do SO permanece aquecido.

| Comando / mapper                   | Configuração                     | Tempo p50 | CPU p50 | Pico RSS p50 | Diagnósticos |
| ---------------------------------- | -------------------------------- | --------- | ------- | ------------ | ------------ |
| vue-tsc                            | default                          | 7.20s     | 11.15s  | 1245 MiB     | 450          |
| Vize check (1T)                    | --servers 1, RAYON_NUM_THREADS=1 | 626.6ms   | 3.01s   | 540 MiB      | 0            |
| Vize check (max)                   | auto servers                     | 498.5ms   | 4.18s   | 151 MiB      | 0            |
| Vize check (--checkers 4)          | --checkers 4                     | 442.7ms   | 5.46s   | 175 MiB      | 0            |
| Vize check (--checkers 8)          | --checkers 8                     | 435.4ms   | 5.23s   | 261 MiB      | 0            |
| Vize check (--checkers 16)         | --checkers 16                    | 447.1ms   | 5.09s   | 444 MiB      | 0            |
| Vize check (--checkers 32)         | --checkers 32                    | 470.9ms   | 5.34s   | 822 MiB      | 0            |
| tsgo + Vize mapper                 | default                          | 259.3ms   | 1.92s   | 245 MiB      | 0            |
| tsgo + Vize mapper (--checkers 4)  | --checkers 4                     | 257.5ms   | 1.95s   | 243 MiB      | 0            |
| tsgo + Vize mapper (--checkers 8)  | --checkers 8                     | 254.3ms   | 1.93s   | 252 MiB      | 0            |
| tsgo + Vize mapper (--checkers 16) | --checkers 16                    | 255.0ms   | 2.13s   | 271 MiB      | 0            |
| tsgo + Vize mapper (--checkers 32) | --checkers 32                    | 268.4ms   | 2.45s   | 313 MiB      | 0            |
| tsgo + Vue mapper                  | default                          | 2.83s     | 6.53s   | 533 MiB      | 450          |
| tsgo + Vue mapper (--checkers 4)   | --checkers 4                     | 2.86s     | 6.52s   | 530 MiB      | 450          |
| tsgo + Vue mapper (--checkers 8)   | --checkers 8                     | 2.75s     | 7.15s   | 527 MiB      | 450          |
| tsgo + Vue mapper (--checkers 16)  | --checkers 16                    | 2.69s     | 7.62s   | 542 MiB      | 450          |
| tsgo + Vue mapper (--checkers 32)  | --checkers 32                    | 2.70s     | 9.75s   | 694 MiB      | 450          |
| tsrs + Vize mapper                 | default                          | 217.1ms   | 680.0ms | 191 MiB      | 0            |
| tsrs + Vize mapper (--fast)        | --fast                           | 211.9ms   | 760.0ms | 201 MiB      | 0            |
| tsrs + Vue mapper                  | default                          | 2.68s     | 4.40s   | 523 MiB      | 450          |
| tsrs + Vue mapper (--fast)         | --fast                           | 2.55s     | 4.73s   | 527 MiB      | 450          |

tsgo: `Version 7.1.0-beta` · tsrs: `Version 7.1.0-beta (tsrs 0.20.1-ts7.1.0-beta, microsoft/TypeScript@3e9236361fa9)` · @vue/content-mapper: `4.0.0-alpha.3` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[Versões exatas dos pacotes](https://github.com/ubugeeei-prod/vize/tree/70da12bb7dab271730fe5bc73c29bcc37d0edbc7/tools/benchmarks) · [Metodologia, variantes e amostras brutas](./architecture/performance-blacksmith.md)

## Versão pública no npm: cargas portáveis: Linux · 0.853.0

**Medição:** 2026-12-06T14:16:52.760Z · **Ambiente:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Medições / aquecimentos:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**Versões exatas dos pacotes:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Lockfile npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação       |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | ---------------- |
| Compilação SFC                                                     | 1,000    | @vue/compiler-sfc (1T) | 59.2ms    | 21.7ms  | 2.7× mais rápido |
| Vite build                                                         | 1,000    | @vitejs/plugin-vue     | 291.2ms   | 153.8ms | 1.9× mais rápido |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 100.3ms   | 108.5ms | 1.1× mais lento  |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 847.1ms   | 434.2ms | 2.0× mais rápido |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 583.0ms   | 286.9ms | 2.0× mais rápido |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 8.5ms     | 10.0ms  | 1.2× mais lento  |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 3.4ms     | 2.2ms   | 1.6× mais rápido |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 3.6ms     | 23.4ms  | 6.4× mais lento  |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 969.9ms   | 418.1ms | 2.3× mais rápido |

## Versão pública no npm: cargas portáveis: macOS · 0.853.0

**Medição:** 2026-12-06T14:16:54.452Z · **Ambiente:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **Medições / aquecimentos:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**Versões exatas dos pacotes:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Lockfile npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação       |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | ---------------- |
| Compilação SFC                                                     | 1,000    | @vue/compiler-sfc (1T) | 42.8ms    | 18.0ms  | 2.4× mais rápido |
| Vite build                                                         | 1,000    | @vitejs/plugin-vue     | 216.1ms   | 170.6ms | 1.3× mais rápido |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 61.9ms    | 69.6ms  | 1.1× mais lento  |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 612.1ms   | 411.0ms | 1.5× mais rápido |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 400.9ms   | 281.3ms | 1.4× mais rápido |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 0.7ms     | 3.9ms   | 5.8× mais lento  |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 10.1ms    | 6.4ms   | 1.6× mais rápido |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 9.4ms     | 50.6ms  | 5.4× mais lento  |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 618.2ms   | 428.8ms | 1.4× mais rápido |

## Versão pública no npm: cargas portáveis: Windows · 0.853.0

**Medição:** 2026-12-06T14:17:37.813Z · **Ambiente:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **Medições / aquecimentos:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Commit do código](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON bruto](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**Versões exatas dos pacotes:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Lockfile npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Tarefa                                                             | Arquivos | Ferramenta existente   | Existente | Vize    | Comparação       |
| ------------------------------------------------------------------ | -------- | ---------------------- | --------- | ------- | ---------------- |
| Compilação SFC                                                     | 1,000    | @vue/compiler-sfc (1T) | 139.8ms   | 29.4ms  | 4.8× mais rápido |
| Vite build                                                         | 1,000    | @vitejs/plugin-vue     | 648.4ms   | 343.1ms | 1.9× mais rápido |
| Vite dev: início do servidor                                       | 1,000    | @vitejs/plugin-vue     | 107.1ms   | 92.1ms  | 1.2× mais rápido |
| Vite dev: primeiro carregamento, client                            | 1,000    | @vitejs/plugin-vue     | 1.21s     | 664.5ms | 1.8× mais rápido |
| Vite dev: primeiro carregamento, ssr                               | 1,000    | @vitejs/plugin-vue     | 863.9ms   | 388.1ms | 2.2× mais rápido |
| Vite dev: edição de componente, hooks de hot update                | 1,000    | @vitejs/plugin-vue     | 26.0ms    | 29.2ms  | 1.1× mais lento  |
| Vite dev: componente editado servido de novo, client + ssr         | 1,000    | @vitejs/plugin-vue     | 5.1ms     | 2.8ms   | 1.8× mais rápido |
| Vite dev: edição do tipo compartilhado, hooks de hot update        | 1,000    | @vitejs/plugin-vue     | 3.7ms     | 28.9ms  | 7.9× mais lento  |
| Vite dev: tipo compartilhado editado servido de novo, client + ssr | 1,000    | @vitejs/plugin-vue     | 1.39s     | 553.4ms | 2.5× mais rápido |

## Como ler os resultados

A suíte completa roda no Linux. macOS e Windows executam apenas as cargas portáveis de compilação, build do Vite e servidor de desenvolvimento, com os pacotes da versão indicada instalados pelo registro público do npm. Compare ferramentas na mesma linha, sem comparar diretamente tempos entre ambientes, versões ou tarefas.

Cada servidor inicia em um processo separado com caches vazios. As requisições seguem os imports SFC transformados, incluindo as URLs ?vue&vize do Vize. Edições de componentes, de tipos compartilhados e suas restaurações precisam produzir saídas client e SSR atualizadas antes de aceitar os tempos. O tempo dos hooks e o de servir as saídas medem partes distintas da edição, não a latência HMR vista no navegador.

[Metodologia, variantes e amostras brutas](./architecture/performance-blacksmith.md)
