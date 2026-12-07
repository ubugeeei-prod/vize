---
title: Benchmarks
description: "Découvrez les tâches où Vize fait gagner du temps et celles où il reste plus lent. Ces mesures utilisent des charges synthétiques ; votre application peut se comporter autrement."
---

<!-- Reviewed translation; source: benchmarks.md; scope: complete document -->

# Benchmarks

<!-- Generated from benchmark JSON. Do not edit numbers by hand. -->

Découvrez les tâches où Vize fait gagner du temps et celles où il reste plus lent. Ces mesures utilisent des charges synthétiques ; votre application peut se comporter autrement.

## Linux : chaîne complète

<a id="sfc-compile"></a>

Compilation depuis le commit indiqué. La chaîne de version renvoyée par cette compilation est `vize 0.474.0-dev`.

**Mesuré le:** 2026-12-06T14:14:44.313Z · **Environnement:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Mesures / préchauffages:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47658407031) · [Commit source](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON brut](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Compilation, lint et formatage utilisent les configurations monothread enregistrées. Le lint compare l’API ESLint Vue recommended au CLI Vize ecosystem, avec les exclusions de règles indiquées ; règles et périmètres de démarrage diffèrent. Les builds conservent la configuration mesurée : Vite précompile toutes les entrées en un lot, au lieu des blocs par défaut. L’instantané complet conserve les mesures parallèles et toutes les configurations. La compilation portable utilise une boucle séquentielle monothread pour les deux outils.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-fr-light.svg" alt="Vize face aux outils existants" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-fr-dark.svg" alt="Vize face aux outils existants" width="720">
</p>

| Tâche                                                            | Fichiers | Outil existant         | Existant | Vize    | Comparaison                                                            |
| ---------------------------------------------------------------- | -------- | ---------------------- | -------- | ------- | ---------------------------------------------------------------------- |
| Compilation SFC                                                  | 15,000   | @vue/compiler-sfc (1T) | 16.76s   | 3.28s   | 5.1× plus rapide                                                       |
| Compilation SFC volumineux                                       | 1        | @vue/compiler-sfc (1T) | 169.0ms  | 35.2ms  | 4.8× plus rapide                                                       |
| Vérification SFC volumineux                                      | 1        | vue-tsc                | 2.90s    | 435.3ms | 6.7× plus rapide                                                       |
| Lint                                                             | 15,000   | eslint-plugin-vue (1T) | 97.46s   | 6.28s   | 15.5× plus rapide                                                      |
| Formatage                                                        | 15,000   | Prettier CLI           | 145.13s  | 4.04s   | 35.9× plus rapide                                                      |
| Vérification des types (tsrs --fast + Vize Content Mapper)       | 500      | vue-tsc                | 7.70s    | 223.7ms | Diagnostics différents ; comparaison impossible (450 vs 0 diagnostics) |
| Build Vite                                                       | 1,000    | @vitejs/plugin-vue     | 1.31s    | 477.8ms | 2.7× plus rapide                                                       |
| Vite dev : démarrage du serveur                                  | 1,000    | @vitejs/plugin-vue     | 115.6ms  | 109.6ms | 1.1× plus rapide                                                       |
| Vite dev : premier chargement, client                            | 1,000    | @vitejs/plugin-vue     | 909.2ms  | 480.6ms | 1.9× plus rapide                                                       |
| Vite dev : premier chargement, ssr                               | 1,000    | @vitejs/plugin-vue     | 632.1ms  | 317.3ms | 2.0× plus rapide                                                       |
| Vite dev : édition d’un composant, hooks de mise à jour à chaud  | 1,000    | @vitejs/plugin-vue     | 6.3ms    | 22.3ms  | 3.5× plus lent                                                         |
| Vite dev : composant édité resservi, client + ssr                | 1,000    | @vitejs/plugin-vue     | 3.9ms    | 2.6ms   | 1.5× plus rapide                                                       |
| Vite dev : édition du type partagé, hooks de mise à jour à chaud | 1,000    | @vitejs/plugin-vue     | 3.6ms    | 26.4ms  | 7.3× plus lent                                                         |
| Vite dev : type partagé édité resservi, client + ssr             | 1,000    | @vitejs/plugin-vue     | 1.01s    | 441.2ms | 2.3× plus rapide                                                       |
| Build Nuxt                                                       | 500      | Nuxt default compiler  | 3.62s    | 3.15s   | 1.2× plus rapide                                                       |
| Musea                                                            | 240      | —                      | n/a      | 118.5ms | indisponible                                                           |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-fr-light.svg" alt="Toutes les étapes mesurées, y compris les plus lentes. Chaque ligne est mise à l’échelle de l’outil le plus lent." width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-fr-dark.svg" alt="Toutes les étapes mesurées, y compris les plus lentes. Chaque ligne est mise à l’échelle de l’outil le plus lent." width="720">
</p>

**Type check: Diagnostics différents ; comparaison impossible.** Les valeurs indiquent diagnostics / code de sortie. Les temps sont conservés sans rapport de vitesse ni classement, car les diagnostics diffèrent, même avec le même moteur. Les erreurs injectées ne démontrent pas une vérification équivalente.

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

Chaque rapport est le temps de l’outil existant divisé par celui de Vize. Toutes les tâches mesurées sont affichées, y compris les plus lentes avec Vize. L’instantané complet contient aussi les comparateurs rejetés et les étapes Musea, sans équivalent existant.

Les rapports de vérification des types comparent Vize et vue-tsc, le vérificateur qu'utilisent aujourd'hui les projets Vue. vue-tsc s'appuie sur le compilateur TypeScript en JavaScript tandis que Vize s'appuie sur tsgo natif : le rapport porte donc sur toute la chaîne d'outils et non sur la seule couche Vue ; les tableaux par classe de moteur de l'instantané complet classent les outils d'un même moteur entre eux pour isoler cette couche. Chaque exécution chronométrée valide le travail de diagnostic, mais la couverture varie selon les outils. Ces rapports ne prouvent ni une précision équivalente ni un gain par rapport à une ancienne version de Vize. Aucun temps ni classement n'est publié pour les comparateurs rejetés.

[Méthodologie, variantes et échantillons bruts](./architecture/performance-blacksmith.md)

## Vérification des types · 500 SFC

Chaque ligne utilise les mêmes SFC générés, les templates stricts et les contrôles d’erreurs injectées. Les politiques de workers sont conservées ; les largeurs et --fast occupent des lignes distinctes. Le CPU inclut les descendants terminés ; le RSS est le pic du plus grand processus individuel, pas la mémoire totale de l’arbre. Chaque exécution de Vize check démarre avec un cache applicatif vide ; le cache OS reste intact. Les diagnostics diffèrent entre certaines lignes ; un rapport de vitesse n’est publié qu’entre lignes aux diagnostics identiques.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-fr-light.svg" alt="Vérification des types · 500 SFC" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-fr-dark.svg" alt="Vérification des types · 500 SFC" width="720">
</p>

| Commande / mapper                  | Configuration                    | Durée p50 | CPU p50 | Pic RSS p50 | Diagnostics |
| ---------------------------------- | -------------------------------- | --------- | ------- | ----------- | ----------- |
| vue-tsc                            | default                          | 7.70s     | 11.92s  | 1306 MiB    | 450         |
| Vize check (1T)                    | --servers 1, RAYON_NUM_THREADS=1 | 637.8ms   | 2.96s   | 572 MiB     | 0           |
| Vize check (max)                   | auto servers                     | 507.8ms   | 4.25s   | 151 MiB     | 0           |
| Vize check (--checkers 4)          | --checkers 4                     | 462.6ms   | 5.61s   | 181 MiB     | 0           |
| Vize check (--checkers 8)          | --checkers 8                     | 457.0ms   | 5.59s   | 261 MiB     | 0           |
| Vize check (--checkers 16)         | --checkers 16                    | 456.9ms   | 5.43s   | 452 MiB     | 0           |
| Vize check (--checkers 32)         | --checkers 32                    | 499.2ms   | 5.64s   | 833 MiB     | 0           |
| tsgo + Vize mapper                 | default                          | 258.4ms   | 1.87s   | 227 MiB     | 0           |
| tsgo + Vize mapper (--checkers 4)  | --checkers 4                     | 257.6ms   | 1.69s   | 229 MiB     | 0           |
| tsgo + Vize mapper (--checkers 8)  | --checkers 8                     | 251.8ms   | 1.89s   | 231 MiB     | 0           |
| tsgo + Vize mapper (--checkers 16) | --checkers 16                    | 257.3ms   | 1.98s   | 248 MiB     | 0           |
| tsgo + Vize mapper (--checkers 32) | --checkers 32                    | 263.3ms   | 2.19s   | 272 MiB     | 0           |
| tsgo + Vue mapper                  | default                          | 2.90s     | 6.53s   | 532 MiB     | 450         |
| tsgo + Vue mapper (--checkers 4)   | --checkers 4                     | 2.87s     | 6.52s   | 538 MiB     | 450         |
| tsgo + Vue mapper (--checkers 8)   | --checkers 8                     | 2.83s     | 6.71s   | 529 MiB     | 450         |
| tsgo + Vue mapper (--checkers 16)  | --checkers 16                    | 2.79s     | 7.28s   | 532 MiB     | 450         |
| tsgo + Vue mapper (--checkers 32)  | --checkers 32                    | 2.76s     | 8.68s   | 622 MiB     | 450         |
| tsrs + Vize mapper                 | default                          | 225.3ms   | 720.0ms | 175 MiB     | 0           |
| tsrs + Vize mapper (--fast)        | --fast                           | 223.7ms   | 800.0ms | 177 MiB     | 0           |
| tsrs + Vue mapper                  | default                          | 2.79s     | 4.65s   | 529 MiB     | 450         |
| tsrs + Vue mapper (--fast)         | --fast                           | 2.70s     | 4.84s   | 533 MiB     | 450         |

tsgo: `Version 7.1.1-rc` · tsrs: `Version 7.1.1-rc (tsrs 7.1.0-rc.1, microsoft/TypeScript@752806420946)` · @vue/content-mapper: `4.0.0-alpha.8` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[Versions exactes des paquets](https://github.com/ubugeeei-prod/vize/tree/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6/tools/benchmarks) · [Méthodologie, variantes et échantillons bruts](./architecture/performance-blacksmith.md)

## Version npm publique : charges portables: Linux · 0.853.0

**Mesuré le:** 2026-12-06T14:16:52.760Z · **Environnement:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Mesures / préchauffages:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Commit source](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON brut](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**Versions exactes des paquets:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Verrou npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Tâche                                                            | Fichiers | Outil existant         | Existant | Vize    | Comparaison      |
| ---------------------------------------------------------------- | -------- | ---------------------- | -------- | ------- | ---------------- |
| Compilation SFC                                                  | 1,000    | @vue/compiler-sfc (1T) | 59.2ms   | 21.7ms  | 2.7× plus rapide |
| Vite build                                                       | 1,000    | @vitejs/plugin-vue     | 291.2ms  | 153.8ms | 1.9× plus rapide |
| Vite dev : démarrage du serveur                                  | 1,000    | @vitejs/plugin-vue     | 100.3ms  | 108.5ms | 1.1× plus lent   |
| Vite dev : premier chargement, client                            | 1,000    | @vitejs/plugin-vue     | 847.1ms  | 434.2ms | 2.0× plus rapide |
| Vite dev : premier chargement, ssr                               | 1,000    | @vitejs/plugin-vue     | 583.0ms  | 286.9ms | 2.0× plus rapide |
| Vite dev : édition d’un composant, hooks de mise à jour à chaud  | 1,000    | @vitejs/plugin-vue     | 8.5ms    | 10.0ms  | 1.2× plus lent   |
| Vite dev : composant édité resservi, client + ssr                | 1,000    | @vitejs/plugin-vue     | 3.4ms    | 2.2ms   | 1.6× plus rapide |
| Vite dev : édition du type partagé, hooks de mise à jour à chaud | 1,000    | @vitejs/plugin-vue     | 3.6ms    | 23.4ms  | 6.4× plus lent   |
| Vite dev : type partagé édité resservi, client + ssr             | 1,000    | @vitejs/plugin-vue     | 969.9ms  | 418.1ms | 2.3× plus rapide |

## Version npm publique : charges portables: macOS · 0.853.0

**Mesuré le:** 2026-12-06T14:16:54.452Z · **Environnement:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **Mesures / préchauffages:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Commit source](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON brut](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**Versions exactes des paquets:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Verrou npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Tâche                                                            | Fichiers | Outil existant         | Existant | Vize    | Comparaison      |
| ---------------------------------------------------------------- | -------- | ---------------------- | -------- | ------- | ---------------- |
| Compilation SFC                                                  | 1,000    | @vue/compiler-sfc (1T) | 42.8ms   | 18.0ms  | 2.4× plus rapide |
| Vite build                                                       | 1,000    | @vitejs/plugin-vue     | 216.1ms  | 170.6ms | 1.3× plus rapide |
| Vite dev : démarrage du serveur                                  | 1,000    | @vitejs/plugin-vue     | 61.9ms   | 69.6ms  | 1.1× plus lent   |
| Vite dev : premier chargement, client                            | 1,000    | @vitejs/plugin-vue     | 612.1ms  | 411.0ms | 1.5× plus rapide |
| Vite dev : premier chargement, ssr                               | 1,000    | @vitejs/plugin-vue     | 400.9ms  | 281.3ms | 1.4× plus rapide |
| Vite dev : édition d’un composant, hooks de mise à jour à chaud  | 1,000    | @vitejs/plugin-vue     | 0.7ms    | 3.9ms   | 5.8× plus lent   |
| Vite dev : composant édité resservi, client + ssr                | 1,000    | @vitejs/plugin-vue     | 10.1ms   | 6.4ms   | 1.6× plus rapide |
| Vite dev : édition du type partagé, hooks de mise à jour à chaud | 1,000    | @vitejs/plugin-vue     | 9.4ms    | 50.6ms  | 5.4× plus lent   |
| Vite dev : type partagé édité resservi, client + ssr             | 1,000    | @vitejs/plugin-vue     | 618.2ms  | 428.8ms | 1.4× plus rapide |

## Version npm publique : charges portables: Windows · 0.853.0

**Mesuré le:** 2026-12-06T14:17:37.813Z · **Environnement:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **Mesures / préchauffages:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Commit source](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON brut](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**Versions exactes des paquets:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Verrou npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Tâche                                                            | Fichiers | Outil existant         | Existant | Vize    | Comparaison      |
| ---------------------------------------------------------------- | -------- | ---------------------- | -------- | ------- | ---------------- |
| Compilation SFC                                                  | 1,000    | @vue/compiler-sfc (1T) | 139.8ms  | 29.4ms  | 4.8× plus rapide |
| Vite build                                                       | 1,000    | @vitejs/plugin-vue     | 648.4ms  | 343.1ms | 1.9× plus rapide |
| Vite dev : démarrage du serveur                                  | 1,000    | @vitejs/plugin-vue     | 107.1ms  | 92.1ms  | 1.2× plus rapide |
| Vite dev : premier chargement, client                            | 1,000    | @vitejs/plugin-vue     | 1.21s    | 664.5ms | 1.8× plus rapide |
| Vite dev : premier chargement, ssr                               | 1,000    | @vitejs/plugin-vue     | 863.9ms  | 388.1ms | 2.2× plus rapide |
| Vite dev : édition d’un composant, hooks de mise à jour à chaud  | 1,000    | @vitejs/plugin-vue     | 26.0ms   | 29.2ms  | 1.1× plus lent   |
| Vite dev : composant édité resservi, client + ssr                | 1,000    | @vitejs/plugin-vue     | 5.1ms    | 2.8ms   | 1.8× plus rapide |
| Vite dev : édition du type partagé, hooks de mise à jour à chaud | 1,000    | @vitejs/plugin-vue     | 3.7ms    | 28.9ms  | 7.9× plus lent   |
| Vite dev : type partagé édité resservi, client + ssr             | 1,000    | @vitejs/plugin-vue     | 1.39s    | 553.4ms | 2.5× plus rapide |

## Lire les résultats

La suite complète tourne sous Linux. macOS et Windows exécutent seulement les tâches portables de compilation, de build Vite et de serveur de développement, avec les paquets de la version indiquée installés depuis le registre npm public. Comparez les outils d’une même ligne, pas les temps entre machines, versions ou tâches.

Chaque serveur démarre dans son propre processus avec des caches vides. Les requêtes suivent les imports SFC transformés, dont les URL ?vue&vize de Vize. Les modifications de composant, de type partagé et leurs annulations doivent fournir des sorties client et SSR à jour avant validation des temps. Les hooks et la remise à disposition des sorties sont des étapes distinctes, pas la latence HMR visible dans le navigateur.

[Méthodologie, variantes et échantillons bruts](./architecture/performance-blacksmith.md)
