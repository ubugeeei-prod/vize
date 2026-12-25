---
title: Caisses
---

<!-- Generated translation; source: architecture/crates.md -->

# Référence à la caisse

> **⚠️ Travaux en cours :** Vize est en développement actif. Voir le canonique
> [Rust crate support tiers](../stability.md#rust-crate-support-tiers) avant de dépendre d’un public
> API.

L’espace de travail Rust de Vize est organisé autour de 20 caisses principales. Chaque caisse possède une voie réutilisable afin que
analyse syntaxique, analyse sémantique, génération de code, linting, formatage, vérification de types et outils de
éditeur puissent partager le même modèle syntaxique.

## Fondation

| Caisse                  | Rôle                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `vize_carton`           | Alloquateur partagé, chaînes, collections de hachages, flags, profiler et utilitaires DOM/tags       |
| `vize_i18n`             | Catalogues de messages des outils et choix de la langue                                              |
| `vize_ast`              | AST du modèle Vue partagé, erreurs du compilateur et options du compilateur                          |
| `vize_parser`           | Tokenizer et parseur de modèles Vue                                                                  |
| `vize_semantic`         | Analyse sémantique, suivi de la portée, métadonnées de liaison, réactivité et assistants TS virtuels |
| `vize_semantic_project` | Analyse sémantique inter-fichiers et diagnostics à l’échelle du projet                               |

## Compilation

| Caisse                | Rôle                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------- |
| `vize_atelier_core`   | Voie de transformation partagée et infrastructure de génération de code                 |
| `vize_compiler_vdom`  | Compilation de modèles orientée VDOM                                                    |
| `vize_compiler_vapor` | Compilation de modèles en mode vapeur                                                   |
| `vize_compiler_ssr`   | Compilation de modèles de rendu côté serveur                                            |
| `vize_compiler_sfc`   | `.vue` analyse syntaxique ainsi que l’orchestration de scripts, de modèles et de styles |
| `vize_compiler_jsx`   | Analyse partagée, réduction et intégration du compilateur JSX/TSX                       |

## Outils de développement

| Caisse                 | Rôle                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| `vize_linter`          | Mise en forme du linter et diagnostic du SFC Vue                                                     |
| `vize_linter_builtin_rules` | Les règles livrées avec le linter |
| `vize_linter_rule` | Ce qu’une règle de lint implémente et lit |
| `vize_formatter`       | Formateur SFC Vue                                                                                    |
| `vize_typechecker`     | Vérification de type consciente de Vue et génération virtuelle de TypeScript                         |
| `vize_language_server` | Implémentation du protocole Language Server                                                          |
| `vize_gallery`         | Analyse syntaxique de l’art Musea, documentation, génération de palettes, autogénération et cœur VRT |
| `vize_inspector`       | Charges utiles d’inspecteur local, métadonnées graphique/diff et rapports de profil                  |
| `vize_tui`             | Primitives d’interface utilisateur terminale utilisées par les expériences orientées TUI             |

## Couches de distribution

| Caisse     | Rôle                                                             |
| ---------- | ---------------------------------------------------------------- |
| `vize_ffi` | Liaisons NAPI et WASM partagées pour les consommateurs JS        |
| `vize`     | CLI Rust-native plus réexportations en caisse pour les documents |

## Notes

- `vize_gallery` 'est le noyau Rust pour les outils d’art de Musea. L’interface de la galerie et le flux de travail dev-server sont
  fourni par `@vizejs/vite-plugin-musea`.
- `vize_inspector` n’est pas publié. Elle possède des artefacts de développeurs locaux tels que des charges utiles d’inspecteur,
  rapports d’agent, métadonnées de graphes croisés et rendu de rapports de profil CLI. Le profileur de
  de bas niveau reste en `vize_carton` car les caisses partagées utilisent leurs propres chemins chauds.
- `vize_ffi` est le pont entre Rust et JS. Des paquets tels que `@vizejs/native` et
  `@vizejs/wasm` publie ses reliures.
  - `vize` est la caisse complète de Rust CLI dans l’espace de travail. Pour la version alpha v1, son canal binaire public est
    GitHub Releases ou Nix, tandis que le paquet npm `vize` est le point d’entrée du package script pris en charge.

## Cartographie des paquets

| Package / Commande          | Caisse principale de rouille                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `vize build`                | `vize`, `vize_compiler_sfc`, `vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr` |
| `vize fmt`                  | `vize`, `vize_formatter`                                                                      |
| `vize lint`                 | `vize`, `vize_linter`                                                                         |
| `vize check`                | `vize`, `vize_typechecker`                                                                    |
| `vize inspector`            | `vize`, `vize_inspector`                                                                      |
| `vize lsp`                  | `vize`, `vize_language_server`                                                                |
| `@vizejs/vite-plugin`       | `vize_ffi`, `vize_compiler_sfc`                                                               |
| `@vizejs/native`            | `vize_ffi`                                                                                    |
| `@vizejs/wasm`              | `vize_ffi`                                                                                    |
| `@vizejs/vite-plugin-musea` | `vize_gallery`, `vize_ffi`                                                                    |
| `@vizejs/musea-mcp-server`  | `vize_gallery`, `vize_ffi`                                                                    |
| `oxlint-plugin-vize`        | `vize_linter`, `vize_ffi`                                                                     |
