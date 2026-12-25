---
title: Créditos
description: Pessoas e feedback da comunidade que moldaram a Vize.
---

<!-- Generated translation; source: credits.md -->

# Créditos

O Vize é moldado por feedback prático de pessoas que o usam contra aplicações reais, ferramentas
adjacentes e experimentos em ecossistemas. Em particular, obrigado a:

- [Blacksmith](https://www.blacksmith.sh/) por patrocinar runners CI/CD de alto desempenho e infraestrutura Testbox, dando ao Vize o processamento necessário para rodar benchmarks frequentes e verificações de compatibilidade em projetos reais.
- [Mates Inc.](https://eng.mates.education/) por permitir que a ubugeeei, sua funcionária, dedicasse tempo de trabalho discricionário ao OSS e por adotar o Vize na versão do site de engenharia da empresa.
- Anthropic, por meio do [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss), pelo apoio ao desenvolvimento contínuo de código aberto do Vize.
- [OpenAI Codex for Open Source](https://openai.com/form/codex-for-oss/) pelo apoio anterior ao desenvolvimento de código aberto do Vize. Esse apoio terminou em setembro de 2026.
- [dmnlk](https://github.com/dmnlk) pelas contribuições contínuas de código e melhorias de desempenho, especialmente no verificador de tipos do Canon. Como committer do Vize, dmnlk recebeu permissão de escrita no repositório. Obrigado por ajudar a desenvolver e manter o Vize.
- [かっこかり](https://github.com/kakkokari-gtyih) para testar continuamente o compilador e o plugin Vite do Vize no [Misskey](https://github.com/misskey-dev/misskey) — um aplicativo Vue com ~103 mil linhas de Vue em 586 SFCs — e enviar relatórios oportunamente conforme a implementação mudava ([report](https://github.com/ubugeeei-prod/vize/discussions/71)).
- [ushironoko](https://github.com/ushironoko) para relatórios de correção dos lados do compilador, linter e CLI do projeto, além de implementações de referência para correções e repositórios de reprodução para casos difíceis.
- [dannote](https://github.com/dannote) por trazer o Vize para a comunidade Elixir por meio do [Volt](https://hexdocs.pm/volt/readme.html), uma cadeia de ferramentas nativa Elixir construída sobre o Vize, e por reportar peças faltantes e enviar PRs enquanto a Volt adotava o Vize como base.
- [umbrella22](https://github.com/umbrella22) para moldar a integração do Plugin Rspack por meio de validação de projetos reais, relatórios sobre o manejo nativo de CSS, feedback de compatibilidade entre Rspack 1.x e 2.x, e orientações sobre padrões que mantêm o comportamento nativo mais recente do CSS utilizável sem regredir configurações antigas do Rspack.
- [n13u](https://x.com/%5Fn13u%5F) e a equipe `#frontend_phpcon_do` para reportar persistentemente casos de correção enquanto construíam um site de conferência baseado em Nuxt com o Vize, levando essa validação até a adoção em produção ([report](https://x.com/%5Fn13u%5F/status/2061408599788892230?s=20), [write-up](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP)).
- [yamanoku](https://github.com/yamanoku) para feedback focado em acessibilidade em torno do Vize e para uso do projeto na migração do site de palestrantes Vue Fes Japão documentada nas notas LT do V-Tokyo Meetup #25 ([write-up](https://scrapbox.io/yamanoku/%E3%81%A8%E3%81%82%E3%82%8B%E3%82%B5%E3%82%A4%E3%83%88%E3%81%8Ckingnize%E3%81%95%E3%82%8C%E3%82%8B%E3%81%BE%E3%81%A7%EF%BD%9ENuxt%E3%81%8B%E3%82%89vuerend_%26_Vize%E3%81%B8)).
- [sevenc-nanashi](https://github.com/sevenc-nanashi) para usar o editor [VOICEVOX](https://github.com/VOICEVOX/voicevox) — uma aplicação Vue baseada em Electron com ~26 mil linhas de Vue em 128 SFCs — como um alvo real para melhorar a precisão do compilador e transformar lacunas no app de produção em feedback concreto ([report](https://github.com/ubugeeei-prod/vize/discussions/955)).
- [jvbianchi](https://github.com/jvbianchi) por fornecer reproduções mínimas em Vue e Nuxt para problemas com tipos de slots genéricos importados e contribuir com correções e testes de regressão para o verificador de tipos e o linter.
- [Q16solver](https://github.com/Q16solver) por migrar o tooling Vue de um monorepo Nuxt para o Vize — verificação de tipos com tsrs e o content mapper, builds de bibliotecas e o build da aplicação Nuxt — e transformar cada diferença em relação ao `vue-tsc` em um relatório preciso com reprodução mínima, cobrindo componentes genéricos e dinâmicos, props de callback inline, mapas de eventos e emissão de declarações.
- [naitokosuke](https://github.com/naitokosuke) por relatórios que cobrem quase todo o toolchain — saída SSR e Vapor do compilador, regras do linter, SSR e builds de produção do Nuxt, o servidor de linguagem, a extensão do VS Code, o content mapper e o Musea — e por correções na extensão do VS Code, no guia de instalação e no ambiente de desenvolvimento.
- [FLPPPPPP](https://github.com/FLPPPPPP) por relatórios precisos sobre `oxlint-vize` e `vize lint` com tipos no Windows, tipos importados de `defineProps` / `defineEmits`, e diferenças entre as regras do Vize e o eslint-plugin-vue — papéis de acessibilidade, nomes de slots, diretivas personalizadas, allowlists de strings nuas e uma execução de lint que não correspondia a nenhum arquivo.
- [warflash](https://github.com/warflash) por um relatório preciso em que `defineProps<Props>()` resolvia uma `interface Props` importada em vez do `type Props` local.
- [wattanx](https://github.com/wattanx) por levar o Vize aos seus projetos e relatar os problemas encontrados: conteúdo sem estilo piscando no SSR do Nuxt, suporte ao Vite 7, tipagem de rotas do Nuxt e tipos de instância de componentes em testes.
- [miyaoka](https://github.com/miyaoka) por levar o Vize aos seus projetos e enviar relatórios precisos sobre a verificação de tipos e o content mapper — componentes Options API, props de runtime, imports de um workspace pnpm e estreitamento de tipos em `v-if` aninhados — e sobre regras do linter.
- [Hal](https://github.com/Hal-Spidernight) por testar o Vize em uma aplicação Nuxt em produção e relatar lacunas em `vize check`, no content mapper, em `vize fmt`, em regras do linter e em `nuxt generate`.
- [naokihaba](https://github.com/naokihaba) por levar o Vize aos seus projetos e relatar o que encontrou, incluindo `useTemplateRef` importado de `#imports` tipado como `{}`.
- [nglmercer](https://github.com/nglmercer) pelas contribuições contínuas de código em toda a toolchain — mais de 40 pull requests mesclados para o verificador de tipos, JSX e TSRX, o linter, as integrações com Vite e Nuxt e a CI — e por relatórios precisos sobre o content mapper e o `oxlint-vize`.

Obrigado também a todos que mencionaram, compartilharam, testaram ou ampliaram o Vize na comunidade, e
a todos conectados a esse trabalho. Esses sinais facilitam ver onde a cadeia de ferramentas é
útil, onde ela quebra e no que deve se tornar a seguir.

Vize é um projeto pessoal da ubugeeei, licenciado sob a licença MIT e mantido como um esforço
não comercial de OSS. Ela não pertence a nenhuma empresa específica, tem a intenção de permanecer aberta e
não está sendo construída com a ideia de uma aquisição.
