---
title: Crédits
description: Les retours des personnes et de la communauté qui ont façonné Vize.
---

<!-- Generated translation; source: credits.md -->

# Crédits

Vize est façonné par des retours pratiques provenant de personnes l’utilisant contre des applications réelles, des outils de
adjacents et des expériences d’écosystème. Merci en particulier à :

- [Blacksmith](https://www.blacksmith.sh/) pour le parrainage de runners CI/CD haute performance et une infrastructure Testbox, offrant à Vize le calcul nécessaire pour exécuter des benchmarks fréquents et des vérifications de compatibilité sur des projets réels.
- [Mates Inc.](https://eng.mates.education/) pour le revenu et la stabilité qui permettent à ubugeeei, qui y travaille, de vivre, et pour avoir adopté Vize dans la construction du site web d’ingénierie de l’entreprise.
- Anthropic, via [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss), pour son soutien au développement open source continu de Vize.
- [OpenAI Codex for Open Source](https://openai.com/form/codex-for-oss/) pour son soutien passé au développement open source de Vize. Ce soutien a pris fin en septembre 2026.
- [dmnlk](https://github.com/dmnlk) pour ses contributions régulières au code et ses améliorations des performances, notamment du vérificateur de types de Canon. En tant que committer de Vize, dmnlk s’est vu accorder un accès en écriture au dépôt. Merci de contribuer au développement et à la maintenance de Vize.
- [かっこかり](https://github.com/kakkokari-gtyih) pour tester en continu le compilateur de Vize et le plugin Vite sur [Misskey](https://github.com/misskey-dev/misskey) — une application Vue avec ~103 000 lignes de Vue sur 586 SFC — et pour envoyer des rapports en temps opportun au fur et à mesure que l’implémentation changeait ([report](https://github.com/ubugeeei-prod/vize/discussions/71)).
- [ushironoko](https://github.com/ushironoko) pour les rapports de corrections provenant des côtés compilateur, linter et CLI du projet, ainsi que des implémentations de référence pour les corrections et des dépôts de reproduction pour les cas difficiles.
- [dannote](https://github.com/dannote) pour avoir intégré Vize dans la communauté Elixir via [Volt](https://hexdocs.pm/volt/readme.html), une chaîne d’outils frontend native Elixir construite sur Vize, et pour signaler les pièces manquantes et envoyer des PR alors que Volt adoptait Vize comme fondation.
- [umbrella22](https://github.com/umbrella22) pour façonner l’intégration du plugin Rspack via la validation de projet réel, des rapports sur la gestion native du CSS, des retours de compatibilité entre Rspack 1.x et 2.x, ainsi que des recommandations sur les paramètres par défaut qui maintiennent le comportement natif du CSS plus récent sans régresser les anciennes configurations Rspack.
- [n13u](https://x.com/%5Fn13u%5F) et l’équipe `#frontend_phpcon_do` pour rapporter de manière persistante les cas de correction tout en construisant un site web de conférence basé sur Nuxt avec Vize, puis en portant cette validation jusqu’à l’adoption en production ([report](https://x.com/%5Fn13u%5F/status/2061408599788892230?s=20), [write-up](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP)).
- [yamanoku](https://github.com/yamanoku) pour les retours axés sur l’accessibilité autour de Vize et pour l’utilisation du projet dans la migration du site des intervenants Vue Fes Japon, documentée dans les notes LT du V-Tokyo Meetup #25 ([write-up](https://scrapbox.io/yamanoku/%E3%81%A8%E3%81%82%E3%82%8B%E3%82%B5%E3%82%A4%E3%83%88%E3%81%8Ckingnize%E3%81%95%E3%82%8C%E3%82%8B%E3%81%BE%E3%81%A7%EF%BD%9ENuxt%E3%81%8B%E3%82%89vuerend_%26_Vize%E3%81%B8)).
- [sevenc-nanashi](https://github.com/sevenc-nanashi) pour utiliser l’éditeur [VOICEVOX](https://github.com/VOICEVOX/voicevox) — une application Vue basée sur Electron avec ~26 000 lignes de Vue réparties sur 128 SFC — comme objectif concret pour améliorer la précision du compilateur et transformer les lacunes dans les applications de production en retour concret ([report](https://github.com/ubugeeei-prod/vize/discussions/955)).
- [jvbianchi](https://github.com/jvbianchi) pour les reproductions minimales sous Vue et Nuxt des problèmes de types des slots génériques importés et les contributions aux correctifs et aux tests de régression du vérificateur de types et du linter.
- [Q16solver](https://github.com/Q16solver) pour la migration de l’outillage Vue d’un monorepo Nuxt vers Vize — vérification des types avec tsrs et le content mapper, builds de bibliothèques et build de l’application Nuxt — et pour avoir transformé chaque écart avec `vue-tsc` en un rapport précis accompagné d’une reproduction minimale, couvrant les composants génériques et dynamiques, les props de callback inline, les tables d’événements et l’émission de déclarations.
- [naitokosuke](https://github.com/naitokosuke) pour des rapports couvrant presque toute la chaîne d’outils — sortie SSR et Vapor du compilateur, règles du linter, SSR et builds de production Nuxt, serveur de langage, extension VS Code, content mapper et Musea — ainsi que pour des corrections de l’extension VS Code, du guide d’installation et de l’environnement de développement.
- [FLPPPPPP](https://github.com/FLPPPPPP) pour des rapports précis sur `oxlint-vize` et `vize lint` avec types sous Windows, les types importés de `defineProps` / `defineEmits`, et les écarts entre les règles Vize et eslint-plugin-vue — rôles d’accessibilité, noms de slots, directives personnalisées, listes d’autorisation des chaînes nues, et un lint qui ne correspondait à aucun fichier.
- [warflash](https://github.com/warflash) pour un rapport précis où `defineProps<Props>()` résolvait une `interface Props` importée au lieu du `type Props` local.
- [wattanx](https://github.com/wattanx) pour avoir adopté Vize dans ses projets et signalé les problèmes rencontrés : flash de contenu non stylé en SSR Nuxt, prise en charge de Vite 7, typage des routes Nuxt et types d’instance de composant dans les tests.
- [miyaoka](https://github.com/miyaoka) pour avoir adopté Vize dans ses projets et envoyé des rapports précis sur la vérification de types et le content mapper — composants Options API, props d’exécution, imports depuis un espace de travail pnpm, affinage de types dans des `v-if` imbriqués — ainsi que sur les règles du linter.
- [Hal](https://github.com/Hal-Spidernight) pour avoir essayé Vize sur une application Nuxt en production et signalé des manques dans `vize check`, le content mapper, `vize fmt`, les règles du linter et `nuxt generate`.
- [naokihaba](https://github.com/naokihaba) pour avoir adopté Vize dans ses projets et signalé ce qu’il a trouvé, notamment `useTemplateRef` importé depuis `#imports` typé `{}`.
- [nglmercer](https://github.com/nglmercer) pour ses contributions de code régulières à l’ensemble de la chaîne d’outils — plus de 40 pull requests fusionnées pour le vérificateur de types, JSX et TSRX, le linter, les intégrations Vite et Nuxt et la CI — et pour des rapports précis sur le content mapper et `oxlint-vize`.

Merci aussi à tous ceux qui ont mentionné, partagé, testé ou amplifié Vize dans la communauté, et
à tous ceux qui sont liés à ce travail. Ces signaux facilitent la détection de la chaîne d’outils
utile, où elle casse et ce qu’elle devrait devenir ensuite.

Vize est un projet personnel d’ubugeeei, sous licence MIT et maintenu comme un effort OSS non commercial
. Elle n’appartient à aucune entreprise spécifique, est destinée à rester ouverte, et
n’est pas construite dans le but d’un rachat.
