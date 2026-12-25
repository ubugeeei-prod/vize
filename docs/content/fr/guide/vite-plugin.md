---
title: Vite Plugin
---

<!-- Reviewed translation; source: guide/vite-plugin.md; scope: native configuration guidance -->

# Vite Plugin

> **⚠️ Travaux en cours :** Vize est en développement actif et n’est pas encore prêt pour une utilisation en production. Testez soigneusement avant d’adopter dans des projets non triviaux.

> **Statut du bundler :** `@vizejs/vite-plugin` est actuellement l’intégration de bundler la plus stable.
> Pour le rollup / webpack / esbuild, utilisez `@vizejs/unplugin`, et pour Rspack, utilisez `@vizejs/rspack-plugin`.
> Ces voies non Vite restent instables et doivent être considérées comme expérimentales.

`@vizejs/vite-plugin` fournit une compilation SFC Vue à vitesse native pour les projets Vite. Il est conçu comme un **remplacement direct** pour `@vitejs/plugin-vue` — vos composants Vue existants fonctionnent sans modification.

## Installation

Installez `vp` une fois depuis le [Vite+ install guide](https://viteplus.dev/guide/install), puis ajoutez les paquets :

```bash
vp install -D @vizejs/vite-plugin
```

Ajoutez `vize` comme dépendance directe si votre projet expose des scripts tels que `vize:lint` et `vize:check`. L’assistant de configuration vient de `@vizejs/vite-plugin/vite-plus`.

## Usage de base

```javascript
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
export default defineConfig({}).withVue({});
```

C’est tout. Remplacez `@vitejs/plugin-vue` par `@vizejs/vite-plugin` et votre projet sera compilé via Rust.

## Importations TypeScript Vue

Ajoutez le package de plugins à `compilerOptions.types` pour rendre les importations `.vue` directes résolubles par
TypeScript sans écrire de cale de `env.d.ts` locale :

```json
{
  "compilerOptions": {
    "types": ["vite/client", "@vizejs/vite-plugin"]
  }
}
```

Cela ne nécessite pas d’ajouter `vize` comme dépendance directe du projet.

Pour les projets Vite Plus, gardez le type de client Vite Plus et ajoutez le package de plugins :

```json
{
  "compilerOptions": {
    "types": ["vite-plus/client", "@vizejs/vite-plugin"]
  }
}
```

## Partager les réglages natifs

Placez les réglages racine dans `defineConfig({ ... })` et passez les réglages Vue directement à `.withVue({ ... })` depuis `@vizejs/vite-plugin/vite-plus`. Exportez cette chaîne sans variable intermédiaire. Les réglages TypeScript restent dans `compilerOptions` et les options de templates dans `vueCompilerOptions` de `tsconfig.json`. Le [guide de configuration](./configuration.md) décrit la recherche et la migration.

<span id="compiler-options"></span>

## Options du compilateur

Les options directes de `vize()` ont priorité, suivies de `config` en ligne, des réglages du projet découverts et des valeurs par défaut. Utilisez `vue:` dans la configuration Vite ; les fichiers dédiés `vize.config.*` ne sont plus pris en charge. `config: false` désactive la recherche automatique.

```ts
vize({
  vueVersion: 3,
  sourceMap: true,
  ssr: false,
  vapor: false,
  customRenderer: false,
  templateSyntax: "standard",
  scanPatterns: ["src/**/*.vue"],
  ignorePatterns: ["node_modules/**", "dist/**", ".git/**"],
});
```

| Option                 | Où le placer                                                | Description                                                                                                                                             |
| ---------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vueVersion`           | `vize({ vueVersion })`                                      | Réglez `0.11`, `1`, `2`ou `"legacy"` pour exécuter en mode compatibilité Vue non invasif et laissez la compilation SFC au compilateur hôte.             |
| `sourceMap`            | `vue.compiler.sourceMap` ou `vize({ sourceMap })`           | Générez des cartes sources. Par défaut, développement activé, production désactivée.                                                                    |
| `ssr`                  | `vue.compiler.ssr` ou `vize({ ssr })`                       | Force la compilation SSR quand le drapeau de compilation SSR de Vite ne suffit pas.                                                                     |
| `vapor`                | `vue.compiler.vapor` ou `vize({ vapor })`                   | Compile les modèles via le backend Vapor.                                                                                                               |
| `jsxMode`              | `vue.compiler.jsxMode` ou `vize({ jsxMode })`               | Backend de sortie par défaut (`"vdom"` / `"vapor"`) pour `.jsx`/`.tsx` composants. Les directives `"use vue:*"` par composant l’emportent.              |
| `customRenderer`       | `vue.compiler.customRenderer` ou `vize({ customRenderer })` | Considérez les balises minuscules non HTML comme des éléments de rendu personnalisés. Ne correspond pas aux balises PascalCase telles que `<TresMesh>`. |
| `customElements`       | `vue.compiler.customElements` ou `vize({ customElements })` | Motifs de balises compilés comme éléments personnalisés. Utilisez `["Tres*"]` pour les balises PascalCase TresJS.                                       |
| `templateSyntax`       | `vue.compiler.templateSyntax` ou `vize({ templateSyntax })` | Choisissez `"standard"`, `"strict"`ou `"quirks"` gestion de la syntaxe du modèle.                                                                       |
| `include`              | `vue.vite.include` ou `vize({ include })`                   | Des fichiers que le plugin devrait compiler.                                                                                                            |
| `exclude`              | `vue.vite.exclude` ou `vize({ exclude })`                   | Des fichiers que le plugin devrait ignorer.                                                                                                             |
| `scanPatterns`         | `vue.vite.scanPatterns` ou `vize({ scanPatterns })`         | Motifs glob à précompiler au démarrage (optionnel). Sans valeur, chaque environnement compile par lots ce que son graphe de modules importe.            |
| `ignorePatterns`       | `vue.vite.ignorePatterns` ou `vize({ ignorePatterns })`     | Les motifs glob étaient sautés lors de la précompilation au démarrage.                                                                                  |
| `configMode`           | `vize({ configMode })`                                      | Utilisez `"root"`, `"auto"`ou `false` pour le chargement de configuration partagé.                                                                      |
| `configFile`           | `vize({ configFile })`                                      | Chargez un fichier de configuration spécifique.                                                                                                         |
| `config`               | `vize({ config })`                                          | Configuration partagée en ligne pour les paramètres d’exécution de Vite Plus.                                                                           |
| `handleNodeModulesVue` | `vize({ handleNodeModulesVue })`                            | Compile `.vue` fichiers importés depuis `node_modules` à la demande.                                                                                    |
| `debug`                | `vize({ debug })`                                           | Imprimer les journaux de débogage des plugins.                                                                                                          |

Recettes courantes :

```ts
// Vapor-oriented build
vize({ vapor: true });

// Balises PascalCase TresJS
vize({
  customRenderer: true,
  customElements: ["Tres*", "primitive"],
});

// Existing templates that rely on parser edge cases, such as
// v-for alias edge parens or `<div />` as a self-closing leaf
vize({ templateSyntax: "quirks" });

// Monorepo package with explicit scan roots
vize({
  root: import.meta.dirname,
  scanPatterns: ["src/**/*.vue", "examples/**/*.vue"],
});

// Legacy Vue / Nuxt 2 Bridge project with an existing host compiler plugin
vize({ vueVersion: 2 });
```

`vueVersion: 0.11`, `1`, `2`et `"legacy"` sont des modes de compatibilité hôte-compilateur. Vize ne compile pas
`.vue` fichiers dans ces modes, n’expose pas la cale API `vite:vue` Vue 3, et n’injecte
pas de drapeaux de fonctionnalités du bundler Vue 3. Gardez le plugin de compilateur Vue existant, `vue-loader`, ou le
propre compilateur de Nuxt 2 configurés normalement.

## Comment ça fonctionne

Le plugin intercepte `.vue` requêtes de fichiers et les compile en utilisant le pipeline Rust-native de Vize via Node.js liaisons NAPI :

1. **Lots guidés par le graphe de modules** — Chaque environnement compile les fichiers `.vue` que son graphe de modules importe, et aucun autre. Un bundler résout les imports d’un module avant de les charger : le premier composant demandé est donc compilé avec ceux que le même module importe, en un seul appel `compileBatch`, parallélisé par Rayon côté Rust. Un environnement qui n’importe aucun composant ne compile rien, et le serveur de développement démarre sans compiler.

2. **Précompilation au démarrage (optionnelle)** — Avec `scanPatterns`, le plugin compile aussi par lots, à `buildStart`, tous les fichiers correspondants, avant toute requête.

3. **HMR** — Lorsqu’un fichier `.vue` change, seul ce fichier est recompilé. Le plugin détecte si le changement est uniquement de style et applique une mise à jour HMR uniquement de style lorsque c’est possible, évitant ainsi un rerendu complet des composants.

4. **Extraction CSS** — Dans les montages de production, tout le CSS à portée des composants Vue est extrait et fusionné en `assets/vize-components.css`, éliminant ainsi la surcharge d’injection par composant.

### Compilation Pipeline

```diagram
.vue file
  → Armature (Parser)          — Tokenizes and parses the SFC structure
  → Croquis (Semantic Analysis) — Analyzes template expressions and bindings
  → Atelier (Compilation)       — Generates optimized JavaScript output
  → Vitrine (NAPI Binding)      — Delivers the result to Node.js
  → Vite module graph            — Served as a virtual module
```

La même couche d’analyse sémantique est réutilisée par le linting et la vérification de types. Voir
[Static Analysis](./static-analysis.md) pour la partie diagnostic du pipeline.

## Comparaison

| Caractéristiques        | @vitejs/plugin-vue | @vizejs/vite-plugin                    |
| ----------------------- | ------------------ | -------------------------------------- |
| Langue                  | JavaScript         | Rouille (NAPI)                         |
| SFC Compilation         | Oui                | Oui                                    |
| Compilation de modèles  | Oui                | Oui                                    |
| Configuration du script | Oui                | Oui                                    |
| Portée CSS              | Oui                | Oui                                    |
| Soutien SSR             | Oui                | Oui                                    |
| HMR                     | Oui                | Oui (optimisation uniquement de style) |
| Précompilation par lots | Non                | Oui (parallèle via Rayon)              |
| CSS Extraction          | Par composant      | File indienne fusionnée                |
| Mode vapeur             | Expérimental       | Première classe (`vize_compiler_vapor`) |

## Fonctionnalités avancées

### Précompilation par lots

`@vitejs/plugin-vue` compile chaque fichier `.vue` séparément, à la première requête. Vize compile les mêmes fichiers, ceux qu’un graphe de modules importe, mais les confie au compilateur natif par lots multithread d’au plus `precompileBatchSize` fichiers :

- **Serveur de développement** — Le serveur démarre sans compiler. Les composants d’une page sont compilés ensemble quand la page en demande un pour la première fois.
- **Constructions de production** — Chaque environnement compile ce qu’il importe. Un composant que rien n’importe n’est jamais compilé.

Pour compiler des fichiers avant toute requête, définissez `scanPatterns` : le plugin précompile alors tous les fichiers correspondants à `buildStart`, dans chaque environnement.

### Réécriture d’actifs statiques

Le plugin réécrit automatiquement les URL des assets statiques dans les modèles. Par exemple :

```vue
<template>
  <img src="./logo.png" />
</template>
```

L’attribut `src` est transféré à une instruction d’importation, permettant à Vite de traiter l’asset via son pipeline d’actifs (hachage, optimisation, etc.).

### Définir le remplacement

Vite saute normalement `import.meta.*` remplacement pour les modules virtuels (préfixé `\0`). Le plugin de Vize applique manuellement des remplacements de définissage pour s’assurer que les valeurs de `import.meta.env.*` fonctionnent correctement dans les composants compilés de Vue.

### Isolement par environnement

Pour la compatibilité Nuxt, le plugin isole `define` valeurs par environnement Vite (client vs. serveur/SSR). Cela empêche les valeurs de l’environnement côté client de fuir dans la sortie SSR.

## Compatibilité Nuxt

Le plugin expose une cale de compatibilité pour les outils qui sondent l’API de `@vitejs/plugin-vue`(comme Nuxt). Cela signifie que Vize fonctionne avec l’intégration intégrée de Nuxt à Vue sans configuration spéciale :

```ts
// nuxt.config.ts — using the dedicated Nuxt module
export default defineNuxtConfig({
  modules: ["@vizejs/nuxt"],
  vize: {
    compiler: true,
  },
});
```

Voir [Nuxt Integration](../integrations/nuxt.md) pour plus de détails.

## Notes

- Le plugin nécessite `@vizejs/native` pour Node.js liaisons NAPI (installées automatiquement en dépendance)
- La compilation en mode vapeur est disponible via `vize_compiler_vapor` (Vue 3.6+)
- La compilation VDOM utilise `vize_compiler_vdom`
- Le plugin prend en charge `virtual:vize-styles` pour importer tout le CSS compilé en module
- `.jsx`/`.tsx` composants Vue sont compilés automatiquement via le même plugin — voir le guide [JSX & TSX](./jsx.md)
- Pour le support expérimental du rollup / webpack / esbuild / rspack, voir [Experimental Bundler Integrations](./unplugin.md)

<span id="configuration-partagée"></span>
