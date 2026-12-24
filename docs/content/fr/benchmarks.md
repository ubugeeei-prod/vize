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

**Mesuré le:** 2026-12-24T04:23:48.540Z · **Environnement:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Mesures / préchauffages:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/51506495382) · [Commit source](https://github.com/ubugeeei-prod/vize/commit/8465548a486ad6fdee1bf53b596616346b893600) · [JSON brut](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Compilation, lint et formatage utilisent les configurations monothread enregistrées. Le lint compare l’API ESLint Vue recommended au CLI Vize ecosystem, avec les exclusions de règles indiquées ; règles et périmètres de démarrage diffèrent. Les builds conservent la configuration mesurée : Vite précompile toutes les entrées en un lot, au lieu des blocs par défaut. L’instantané complet conserve les mesures parallèles et toutes les configurations. La compilation portable utilise une boucle séquentielle monothread pour les deux outils.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-fr-light.svg" alt="Vize face aux outils existants" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-fr-dark.svg" alt="Vize face aux outils existants" width="720">
</p>

| Tâche                                                            | Fichiers | Outil existant         | Existant | Vize    | Comparaison        |
| ---------------------------------------------------------------- | -------- | ---------------------- | -------- | ------- | ------------------ |
| Compilation SFC                                                  | 15,000   | @vue/compiler-sfc (1T) | 17.52s   | 3.41s   | 5.1× plus rapide   |
| Compilation SFC volumineux                                       | 1        | @vue/compiler-sfc (1T) | 195.7ms  | 33.8ms  | 5.8× plus rapide   |
| Vérification SFC volumineux                                      | 1        | vue-tsc                | 3.34s    | 489.2ms | 6.8× plus rapide   |
| Lint                                                             | 15,000   | eslint-plugin-vue (1T) | 109.34s  | 5.32s   | 20.6× plus rapide  |
| Formatage                                                        | 15,000   | Prettier CLI           | 159.07s  | 4.33s   | 36.7× plus rapide  |
| Vérification des types (tsc 7 + Vize mapper)                     | 15,000   | vue-tsc                | 261.99s  | 2.55s   | 102.8× plus rapide |
| Build Vite                                                       | 5,000    | @vitejs/plugin-vue     | 7.45s    | 3.56s   | 2.1× plus rapide   |
| Vite dev : démarrage du serveur                                  | 1,000    | @vitejs/plugin-vue     | 99.4ms   | 108.9ms | 1.1× plus lent     |
| Vite dev : premier chargement, client                            | 1,000    | @vitejs/plugin-vue     | 958.9ms  | 524.9ms | 1.8× plus rapide   |
| Vite dev : premier chargement, ssr                               | 1,000    | @vitejs/plugin-vue     | 696.2ms  | 374.5ms | 1.9× plus rapide   |
| Vite dev : édition d’un composant, hooks de mise à jour à chaud  | 1,000    | @vitejs/plugin-vue     | 9.8ms    | 26.9ms  | 2.8× plus lent     |
| Vite dev : composant édité resservi, client + ssr                | 1,000    | @vitejs/plugin-vue     | 4.1ms    | 2.5ms   | 1.6× plus rapide   |
| Vite dev : édition du type partagé, hooks de mise à jour à chaud | 1,000    | @vitejs/plugin-vue     | 3.8ms    | 31.1ms  | 8.1× plus lent     |
| Vite dev : type partagé édité resservi, client + ssr             | 1,000    | @vitejs/plugin-vue     | 1.12s    | 515.8ms | 2.2× plus rapide   |
| Build Nuxt                                                       | 2,000    | Nuxt default compiler  | 8.83s    | 7.28s   | 1.2× plus rapide   |
| Musea                                                            | 240      | —                      | n/a      | 127.1ms | indisponible       |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-fr-light.svg" alt="Chaque étape a sa propre échelle de temps. Comparez les barres d’une même étape." width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-fr-dark.svg" alt="Chaque étape a sa propre échelle de temps. Comparez les barres d’une même étape." width="720">
</p>

Chaque rapport est le temps de l’outil existant divisé par celui de Vize. Toutes les tâches mesurées sont affichées, y compris les plus lentes avec Vize. L’instantané complet contient aussi les comparateurs rejetés et les étapes Musea, sans équivalent existant.

Les rapports de vérification des types comparent Vize et vue-tsc, le vérificateur qu'utilisent aujourd'hui les projets Vue. vue-tsc s'appuie sur le compilateur TypeScript en JavaScript tandis que Vize s'appuie sur tsgo natif : le rapport porte donc sur toute la chaîne d'outils et non sur la seule couche Vue ; les tableaux par classe de moteur de l'instantané complet classent les outils d'un même moteur entre eux pour isoler cette couche. Chaque exécution chronométrée valide le travail de diagnostic, mais la couverture varie selon les outils. Ces rapports ne prouvent ni une précision équivalente ni un gain par rapport à une ancienne version de Vize. Aucun temps ni classement n'est publié pour les comparateurs rejetés.

[Méthodologie, variantes et échantillons bruts](./architecture/performance-blacksmith.md)

## Vérification des types · 15,000 SFC

Chaque ligne utilise les mêmes SFC générés, les templates stricts et les contrôles d’erreurs injectées. Les politiques de workers sont conservées ; les largeurs et --fast occupent des lignes distinctes. Le CPU inclut les descendants terminés ; le RSS est le pic du plus grand processus individuel, pas la mémoire totale de l’arbre. Chaque exécution de Vize check démarre avec un cache applicatif vide ; le cache OS reste intact. Chaque ligne rapporte les mêmes 0 diagnostics et le même code de sortie : les durées comparent le même travail de vérification. vue-tsc épuise le tas par défaut de Node sur ce corpus : chaque processus Node du job de vérification des types tourne avec `NODE_OPTIONS=--max-old-space-size=65536` ; les vérificateurs natifs ne sont pas concernés.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-fr-light.svg" alt="Vérification des types · 15,000 SFC" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-fr-dark.svg" alt="Vérification des types · 15,000 SFC" width="720">
</p>

| Commande / mapper           | Configuration                    | Durée p50 | CPU p50 | Pic RSS p50 | Diagnostics |
| --------------------------- | -------------------------------- | --------- | ------- | ----------- | ----------- |
| vue-tsc                     | default                          | 261.99s   | 404.54s | 25924 MiB   | 0           |
| Vize check (1T)             | --servers 1, RAYON_NUM_THREADS=1 | 12.22s    | 85.44s  | 12174 MiB   | 0           |
| Vize check (max)            | auto servers                     | 8.07s     | 82.59s  | 12363 MiB   | 0           |
| tsc 7 + Vize mapper         | default                          | 2.55s     | 42.01s  | 4555 MiB    | 0           |
| tsc 7 + Vue mapper          | default                          | 65.94s    | 188.17s | 14371 MiB   | 0           |
| bun check + Vize mapper     | default                          | 3.13s     | 19.51s  | 2243 MiB    | 0           |
| bun check + Vue mapper      | default                          | 55.08s    | 122.78s | 5267 MiB    | 0           |
| tsrs + Vize mapper          | default                          | 1.77s     | 14.84s  | 2465 MiB    | 0           |
| tsrs + Vize mapper (--fast) | --fast                           | 1.73s     | 15.34s  | 2479 MiB    | 0           |
| tsrs + Vue mapper           | default                          | 58.53s    | 95.76s  | 7371 MiB    | 0           |
| tsrs + Vue mapper (--fast)  | --fast                           | 55.44s    | 98.72s  | 7462 MiB    | 0           |

tsc 7: `Version 7.1.2` · bun: `1.5.0` · tsrs: `Version 7.1.2 (tsrs 7.1.0, microsoft/TypeScript@715a8bf8d11b)` · @vue/content-mapper: `4.0.0-alpha.17` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[Versions exactes des paquets](https://github.com/ubugeeei-prod/vize/tree/8465548a486ad6fdee1bf53b596616346b893600/tools/benchmarks) · [Méthodologie, variantes et échantillons bruts](./architecture/performance-blacksmith.md)

## Version npm publique : charges portables: Linux · 0.857.0

**Mesuré le:** 2026-12-07T04:47:44.234Z · **Environnement:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Mesures / préchauffages:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Commit source](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [JSON brut](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**Versions exactes des paquets:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Verrou npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Tâche                                                            | Fichiers | Outil existant         | Existant | Vize    | Comparaison      |
| ---------------------------------------------------------------- | -------- | ---------------------- | -------- | ------- | ---------------- |
| Compilation SFC                                                  | 1,000    | @vue/compiler-sfc (1T) | 58.0ms   | 22.1ms  | 2.6× plus rapide |
| Vite build                                                       | 1,000    | @vitejs/plugin-vue     | 295.3ms  | 162.0ms | 1.8× plus rapide |
| Vite dev : démarrage du serveur                                  | 1,000    | @vitejs/plugin-vue     | 106.9ms  | 110.4ms | 1.03× plus lent  |
| Vite dev : premier chargement, client                            | 1,000    | @vitejs/plugin-vue     | 860.0ms  | 425.1ms | 2.0× plus rapide |
| Vite dev : premier chargement, ssr                               | 1,000    | @vitejs/plugin-vue     | 590.4ms  | 283.7ms | 2.1× plus rapide |
| Vite dev : édition d’un composant, hooks de mise à jour à chaud  | 1,000    | @vitejs/plugin-vue     | 9.2ms    | 9.9ms   | 1.1× plus lent   |
| Vite dev : composant édité resservi, client + ssr                | 1,000    | @vitejs/plugin-vue     | 3.6ms    | 2.2ms   | 1.7× plus rapide |
| Vite dev : édition du type partagé, hooks de mise à jour à chaud | 1,000    | @vitejs/plugin-vue     | 3.5ms    | 22.9ms  | 6.5× plus lent   |
| Vite dev : type partagé édité resservi, client + ssr             | 1,000    | @vitejs/plugin-vue     | 978.4ms  | 423.7ms | 2.3× plus rapide |

## Version npm publique : charges portables: macOS · 0.857.0

**Mesuré le:** 2026-12-07T04:48:17.612Z · **Environnement:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **Mesures / préchauffages:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Commit source](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [JSON brut](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**Versions exactes des paquets:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Verrou npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Tâche                                                            | Fichiers | Outil existant         | Existant | Vize    | Comparaison      |
| ---------------------------------------------------------------- | -------- | ---------------------- | -------- | ------- | ---------------- |
| Compilation SFC                                                  | 1,000    | @vue/compiler-sfc (1T) | 41.5ms   | 17.4ms  | 2.4× plus rapide |
| Vite build                                                       | 1,000    | @vitejs/plugin-vue     | 208.3ms  | 175.9ms | 1.2× plus rapide |
| Vite dev : démarrage du serveur                                  | 1,000    | @vitejs/plugin-vue     | 61.1ms   | 68.2ms  | 1.1× plus lent   |
| Vite dev : premier chargement, client                            | 1,000    | @vitejs/plugin-vue     | 602.9ms  | 397.3ms | 1.5× plus rapide |
| Vite dev : premier chargement, ssr                               | 1,000    | @vitejs/plugin-vue     | 383.2ms  | 275.4ms | 1.4× plus rapide |
| Vite dev : édition d’un composant, hooks de mise à jour à chaud  | 1,000    | @vitejs/plugin-vue     | 0.8ms    | 3.8ms   | 4.6× plus lent   |
| Vite dev : composant édité resservi, client + ssr                | 1,000    | @vitejs/plugin-vue     | 9.8ms    | 6.1ms   | 1.6× plus rapide |
| Vite dev : édition du type partagé, hooks de mise à jour à chaud | 1,000    | @vitejs/plugin-vue     | 9.3ms    | 49.0ms  | 5.3× plus lent   |
| Vite dev : type partagé édité resservi, client + ssr             | 1,000    | @vitejs/plugin-vue     | 600.7ms  | 416.2ms | 1.4× plus rapide |

## Version npm publique : charges portables: Windows · 0.857.0

**Mesuré le:** 2026-12-07T04:48:55.514Z · **Environnement:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **Mesures / préchauffages:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Commit source](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [JSON brut](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**Versions exactes des paquets:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[Verrou npm](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Tâche                                                            | Fichiers | Outil existant         | Existant | Vize    | Comparaison      |
| ---------------------------------------------------------------- | -------- | ---------------------- | -------- | ------- | ---------------- |
| Compilation SFC                                                  | 1,000    | @vue/compiler-sfc (1T) | 139.8ms  | 25.9ms  | 5.4× plus rapide |
| Vite build                                                       | 1,000    | @vitejs/plugin-vue     | 620.9ms  | 352.4ms | 1.8× plus rapide |
| Vite dev : démarrage du serveur                                  | 1,000    | @vitejs/plugin-vue     | 105.7ms  | 90.1ms  | 1.2× plus rapide |
| Vite dev : premier chargement, client                            | 1,000    | @vitejs/plugin-vue     | 1.21s    | 677.4ms | 1.8× plus rapide |
| Vite dev : premier chargement, ssr                               | 1,000    | @vitejs/plugin-vue     | 839.0ms  | 386.2ms | 2.2× plus rapide |
| Vite dev : édition d’un composant, hooks de mise à jour à chaud  | 1,000    | @vitejs/plugin-vue     | 17.9ms   | 23.5ms  | 1.3× plus lent   |
| Vite dev : composant édité resservi, client + ssr                | 1,000    | @vitejs/plugin-vue     | 5.3ms    | 2.7ms   | 1.9× plus rapide |
| Vite dev : édition du type partagé, hooks de mise à jour à chaud | 1,000    | @vitejs/plugin-vue     | 3.6ms    | 30.5ms  | 8.5× plus lent   |
| Vite dev : type partagé édité resservi, client + ssr             | 1,000    | @vitejs/plugin-vue     | 1.35s    | 536.0ms | 2.5× plus rapide |

## Lire les résultats

La suite complète tourne sous Linux. macOS et Windows exécutent seulement les tâches portables de compilation, de build Vite et de serveur de développement, avec les paquets de la version indiquée installés depuis le registre npm public. Comparez les outils d’une même ligne, pas les temps entre machines, versions ou tâches.

Chaque serveur démarre dans son propre processus avec des caches vides. Les requêtes suivent les imports SFC transformés, dont les URL ?vue&vize de Vize. Les modifications de composant, de type partagé et leurs annulations doivent fournir des sorties client et SSR à jour avant validation des temps. Les hooks et la remise à disposition des sorties sont des étapes distinctes, pas la latence HMR visible dans le navigateur.

[Méthodologie, variantes et échantillons bruts](./architecture/performance-blacksmith.md)
