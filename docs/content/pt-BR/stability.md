---
title: Estabilidade
description: Níveis de suporte ao Vize v1 alpha, promessas de compatibilidade e superfícies experimentais.
---

<!-- Generated translation; source: stability.md -->

# Estabilidade

Vize está caminhando para uma versão alfa v1. O contrato alfa é intencionalmente mais restrito do que um contrato
v1 estável: ele nomeia as superfícies que devem ser utilizáveis pelos primeiros adotantes, enquanto mantém espaço para
mudanças internas e integrações experimentais rapidamente. O projeto completo ainda não é uma cadeia de ferramentas completamente
pronta para produção; As decisões de liberação devem usar o
[production-readiness checklist](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/production-readiness%2Emd).
janelas de depreciação, regras do SemVer e suporte a linhas de lançamento estão detalhados no
[support policy](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/support-policy%2Emd).

## Contrato de Versionamento

Antes da estabilidade da v1, qualquer pré-lançamento pode incluir mudanças que não se venham nem parar. O Vize ainda trata mudanças quebradas como material
nota de lançamento, especialmente quando afetam entradas de pacotes, flags de CLI, campos de configuração
códigos de diagnóstico ou saída gerada.

A linha alfa v1 usa estas regras:

| Superfície                                        | Expectativa Alpha                                                                                    |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Nomes de pacotes publicados                       | Deve permanecer disponível ou ser enviado com notas de migração                                      |
| Comandos e sinalizações CLI documentados          | Deve evitar mudanças de comportamento silenciosas                                                    |
| Campos de configuração documentados               | Deve manter nomes e formas de valor estáveis, a menos que as notas de lançamento indicem uma mudança |
| Códigos diagnósticos listados nos documentos      | Devem permanecer reconhecíveis para que supressões e relatórios de correção continuem úteis          |
| APIs publicadas do Rust crate                     | Siga abaixo o nível por caixa e o contrato de depreciação                                            |
| Componentes internos da caixa Rust não exportados | Pode mudar sem suporte à migração antes da v1 estável                                                |
| Código gerado e saída virtual de TS               | Pode mudar quando necessário para correção, compatibilidade, desempenho ou diagnóstico               |

## Suporte em Tempo de Execução

O Node.js padrão para pacotes públicos de runtime npm é o Node 22, incluindo
`oxlint-plugin-vize`. O plugin Oxlint declara `^22 || >= 24` então o Nó 22 e o Nó 24 ou mais recentes
são permitidos, enquanto o Nó 23 permanece fora da matriz de compatibilidade testada.

O fluxo de trabalho de lançamento cria pacotes nativos para macOS, Linux e Windows em x64 e arm64
onde o pacote declara suporte. Os trabalhos de compatibilidade de CI cobrem o chão declarado do Nó e a versão
atual do projeto do Nó.

A matriz de fumaça totalmente instalada de zero (`.github/workflows/06-native-smoke.yml`) roda em uma cadência semanal de
e sob demanda, não em toda campanha de PR. Ele exerce o caminho de instalação de pacotes publicado em
runners hospedados no GitHub para linux-x64-gnu, linux-arm64-gnu, darwin-arm64 e win32-x64-msvc; Os
alvos restantes Darwin-x64 e Win32-ARM64-MSVC permanecem em runners hospedados específicos da arquitetura.
A matriz corre contra o Nó 22 e o Nó 24. As tags de release permanecem bloqueadas pelo fluxo de trabalho de lançamento
a fumaça de instalar tarball antes da publicação dos pacotes npm. As verificações de fumaça em tempo de funcionamento `vize --version`,
`vize check`, `@vizejs/native` tanto `require` quanto `import`, e uma
`@vizejs/vite-plugin` `vite build` a partir de bolas de asfalto instaladas.

Dois alvos declarados de musl Linux não estão atualmente sendo exercidos por um runner de instalação nova hospedado.
Eles são cobertos por artefatos de build por plataforma, além do `@vizejs/native-*`
resolvedor de dependência opcional até que uma fumaça Alpine conteinerizada possa preparar o
tarball nativo correspondente:

| Alvo             | Intervalo de corredores hospedados                                            | Cobertura compensatória                                                                           |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Linux-x64-musl   | Nenhuma VM Alpine/musl hospedada no GitHub está disponível como runner nativo | O projeto de construção emite a bola de tar musl; Manual `node:alpine` fumaça.                    |
| Linux-ARM64-MUSL | Os runners hospedados em Arm64 são Ubuntu GNU, não hosts nativos Alpine/musl  | O projeto de construção emite a bola de bolas de bolas de musl arm64; manual Alpine arm64 fumaça. |

O fechamento desses intervalos é acompanhado junto com [#493](https://github.com/ubugeeei-prod/vize/issues/493).

A versão mínima suportada de Rust (MSRV) para o workspace é declarada em `Cargo.toml` sob
`[workspace.package].rust-version`. A cadeia de ferramentas de desenvolvimento fixada por `rust-toolchain.toml`
pode ser a mesma versão ou mais recente. Antes da v1 se estabilizar, o MSRV pode avançar em qualquer pré-lançamento;
a mudança é mencionada nas notas de lançamento quando muda. Empacotadores posteriores devem ler
`rust-version` do `Cargo.toml` de uma caixa, em vez de inferir a partir do arquivo da toolchain.

## Canais de Lançamento

Cada pacote, crate, extensão e asset de lançamento publicado pertence a exatamente um canal de
lançamento, um produto e um responsável. O canal indica a linha de produto com que o artefato é
distribuído; os níveis de suporte abaixo indicam a maturidade da API atual. Todos os canais ainda
são lançados juntos com um único número de versão, então compartilhar a versão não significa
compartilhar a maturidade. A maioria dos pacotes npm também registra o canal em `metadata.vize.channel`. A tabela é
gerada a partir de `.x/support/release/product-channels.ts`.

A tabela também inclui artefatos que aguardam a primeira publicação. Uma entrada npm ou JSR identifica o canal de distribuição registrado, sem indicar que o pacote já está disponível nesse registro.

<!-- product-channels:start -->

| Canal | Produto | Responsável | Artefatos |
| --- | --- | --- | --- |
| v1 alfa | Compilador (VDOM e Vapor) | `compiler/vize_atelier` | npm: `vize`, `@vizejs/native`, `@vizejs/native-darwin-arm64`, `@vizejs/native-darwin-x64`, `@vizejs/native-linux-arm64-gnu`, `@vizejs/native-linux-arm64-musl`, `@vizejs/native-linux-x64-gnu`, `@vizejs/native-linux-x64-musl`, `@vizejs/native-win32-arm64-msvc`, `@vizejs/native-win32-x64-msvc`, `@vizejs/wasm`, `@vizejs/compile`, `@vizejs/locale-ja`, `@vizejs/locale-zh`; crates.io: `vize_carton`, `vize_i18n`, `vize_ast`, `vize_parser`, `vize_semantic`, `vize_atelier_core`, `vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr`, `vize_compiler_sfc`; JSR: `@vizejs/vize`; GitHub Releases: `vize-<target>.tar.gz`, `vize-<target>.zip` |
| v1 alfa | Integração com Vite | `integrations/@vizejs/vite-plugin` | npm: `@vizejs/vite-plugin`, `@vizejs/unplugin`; JSR: `@vizejs/vite-plugin`, `@vizejs/unplugin` |
| v1 alfa | Integração com Nuxt | `integrations/@vizejs/nuxt` | npm: `@vizejs/nuxt`, `@vizejs/nuxt-lint-config`; JSR: `@vizejs/nuxt`, `@vizejs/nuxt-lint-config` |
| v1 alfa | Linter nativo | `linter/vize_linter` | npm: `oxlint-plugin-vize`, `@vizejs/lint`; crates.io: `vize_linter`, `vize_linter_builtin_rules`, `vize_linter_rule`; JSR: `@vizejs/oxlint-plugin-vize` |
| v1 alfa | Verificador de tipos e Content Mapper | `typechecker/vize_typechecker` | npm: `@vizejs/typecheck`, `@vizejs/content-mapper`; crates.io: `vize_content_mapper_typechecker`, `vize_corsa`, `vize_typechecker`, `vize_typechecker_client`, `vize_typechecker_config`, `vize_typechecker_generator`, `vize_typechecker_projector`, `vize_typechecker_resolver`, `vize_typechecker_session` |
| v1 alfa | LSP e extensões de editor | `lsp/vize_language_server` | npm: `@vizejs/lsp`, `@vizejs/typescript-vue-plugin`; crates.io: `vize_language_server`, `vize_incremental`; VS Code Marketplace: `vize`; Open VSX: `vize`; GitHub Releases: `vize.vsix`, `vize-<platform>.vsix`, `zed-vize-extension.tar.gz`, `nvim-vize-extension.tar.gz`, `vim-vize-extension.tar.gz`, `helix-vize-extension.tar.gz`, `emacs-vize-extension.tar.gz` |
| v1 alfa | SDK de plugins | `plugins/@vizejs/plugin-sdk` | npm: `@vizejs/plugin-sdk`; JSR: `@vizejs/plugin-sdk` |
| v1 alfa | Formatador Glyph | `formatter/vize_formatter` | npm: `@vizejs/fmt`; crates.io: `vize_formatter` |
| v1 alfa | Musea | `musea/vize_gallery` | npm: `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/musea-nuxt`; crates.io: `vize_gallery`; JSR: `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/musea-nuxt`; VS Code Marketplace: `vize-art` |
| Desenvolvimento inicial | Fundamentos de aplicação | `library/runtime` | npm: `@vizejs/lib-button`, `@vizejs/lib-dialog`, `@vizejs/lib-events`, `@vizejs/lib-fetch`, `@vizejs/lib-query`, `@vizejs/lib-state`, `@vizejs/lib-validation`, `@vizejs/composable`, `@vizejs/data`, `@vizejs/router`, `@vizejs/state`, `@vizejs/devtools`; JSR: `@vizejs/composable`, `@vizejs/data`, `@vizejs/router` |
| Desenvolvimento inicial | Doctor e análise de projeto | `doctor/vize_doctor` | npm: `@vizejs/doctor`, `@vizejs/curator`; crates.io: `vize_doctor`, `vize_semantic_project` |
| Prévia v2 | UI | `ui/@vizejs/ui` | npm: `@vizejs/ui`; JSR: `@vizejs/ui` |
| Prévia v2 | Fresco | `fresco/vize_tui` | npm: `@vizejs/fresco`, `@vizejs/fresco-native`, `@vizejs/create-fresco`, `@vizejs/tui`; crates.io: `vize_tui`; JSR: `@vizejs/fresco` |
| Prévia v2 | Dialetos JSX e TSRX | `compiler/vize_compiler_jsx` | npm: `@vizejs/compile-jsx`, `@vizejs/compile-tsrx`; crates.io: `vize_compiler_jsx` |
| Prévia v2 | Adaptadores de builders, ESLint, Prettier e Volar | `integrations/adapters` | npm: `@vizejs/babel-plugin`, `@vizejs/rspack-plugin`, `@vizejs/turbopack-plugin`, `@vizejs/parcel-transformer`, `@vizejs/parcel-transformer-native`, `eslint-plugin-vize`, `prettier-plugin-vize`, `@vizejs/volar-plugin`; JSR: `@vizejs/babel-plugin`, `@vizejs/rspack-plugin` |
| Prévia v2 | Níveis Davinci | `davinci/levels` | crates.io: `vize_shared_lib`, `vize_shared_lib_derive`, `vize_ir_l1`, `vize_ir_l1_to_l2`, `vize_ir_l2`, `vize_ir_l2_to_l3`, `vize_ir_l3`, `vize_ir_l4` |

<!-- product-channels:end -->

## Níveis de Suporte a Pacotes

| Tier                      | Pacotes                                                                                                                                                                                            | Contrato                                                                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suporte Alpha             | `vize`, `@vizejs/native`, `@vizejs/vite-plugin`                                                                                                                                                    | Destinado a testes iniciais de produção com alterações de quebra respaldadas por releasenote de lançamento.                                             |
| Suporte Alpha | `@vizejs/locale-ja`, `@vizejs/locale-zh` | Catálogos opcionais de mensagens em japonês e chinês para `vize`, `@vizejs/native` e `@vizejs/wasm`; apenas o inglês vem embutido. Chaves e textos acompanham a versão com que são publicados. |
| Prévia de compatibilidade | `@vizejs/unplugin`, `@vizejs/rspack-plugin`, `@vizejs/nuxt`, `@vizejs/nuxt-lint-config`, `@vizejs/musea-nuxt`                                                                                      | Espera-se que funcione para configurações comuns de host, mas a compatibilidade host-framework pode avançar rapidamente.                                |
| Experimental              | `oxlint-plugin-vize`, `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/wasm`                                                                                                      | Pacotes públicos, mas APIs, comandos, saída e formato de fluxo de trabalho podem mudar durante o alfa.                                                  |
| Experimental              | `@vizejs/lint`, `@vizejs/fmt`, `@vizejs/typecheck`, `@vizejs/content-mapper`, `@vizejs/compile`, `@vizejs/compile-jsx`, `@vizejs/compile-tsrx`, `@vizejs/doctor`, `@vizejs/curator`, `@vizejs/lsp` | Pontos de entrada focados na versão do `vize`; os comandos são os do `vize`, mas a estrutura dos pacotes e as dependências podem mudar durante a alpha. |
| Incubação                 | `@vizejs/fresco`, `@vizejs/tui`, `@vizejs/fresco-native`, pacotes de extensão de editor                                                                                                            | Útil para desenvolvimento e feedback, mas ainda não faz parte da meta de produção da alpha v1.                                                          |

## Níveis de Suporte de Caixas de Ferrugem

Esta tabela é o contrato de compatibilidade canônico para consumidores crates.io. Ele cobre todas as caixas
cujos metadados do Cargo permitem publicação, incluindo caixas temporariamente adiadas pelo lançamento
publicador enquanto o primeiro lançamento crates.io está preparado. Módulos privados e detalhes
implementação não são superfícies de compatibilidade.

<!-- rust-crate-support:start -->

| Caixa                | Tier                      | Público-alvo                                             | Ponto de entrada pública                                  | Remoção / depreciação                      |
| -------------------- | ------------------------- | -------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------ |
| `vize_carton`        | Suporte Alpha             | Autores do compilador e biblioteca Vize                  | `vize_carton::{Allocator, Bump, FxHashMap}`               | Um minor com `#[deprecated]`               |
| `vize_ast`        | Suporte Alpha             | Autores do AST e integração de compiladores              | `vize_ast::{RootNode, CompilerOptions}`                | Um minor com `#[deprecated]`               |
| `vize_parser`      | Suporte Alpha             | Ferramentas que analisam templates do Vue                | `vize_parser::{parse, Parser, Tokenizer}`               | Uma menor com `#[deprecated]`              |
| `vize_semantic`       | Prévia de compatibilidade | Autores de ferramentas semânticas e com perfil de tipos  | `vize_semantic::{Croquis, Drawer}`                         | Um minor com `#[deprecated]`               |
| `vize_semantic_project`    | Experimental              | Experimentos de análise de projeto inteiro com opt-in    | `vize_semantic_project::CrossFileAnalyzer`                      | Sem mínimo; Quebras de nota quando prático |
| `vize_atelier_core`  | Suporte Alpha             | Autores de backend de compiladores personalizados do Vue | `vize_atelier_core::{transform, generate}`                | Um menor com `#[deprecated]`               |
| `vize_compiler_vdom`   | Suporte Alpha             | Integrações com compiladores e bundlers VDOM             | `vize_compiler_vdom::compile_template`                      | Um minor com `#[deprecated]`               |
| `vize_compiler_vapor` | Experimental              | Integrações com compiladores Opt-in com Vapor            | `vize_compiler_vapor::compile_vapor`                       | Sem mínimo; Quebras de nota quando prático |
| `vize_compiler_ssr`   | Prévia de compatibilidade | Autores de SSR e integração de frameworks                | `vize_compiler_ssr::compile_ssr`                           | Um menor com `#[deprecated]`               |
| `vize_compiler_sfc`   | Suporte Alpha             | Autores de ferramentas e bundlers SFC                    | `vize_compiler_sfc::{parse_sfc, compile_sfc}`              | Um minor com `#[deprecated]`               |
| `vize_compiler_jsx`   | Prévia de compatibilidade | Autores do compilador e ferramentas JSX/TSX              | `vize_compiler_jsx::{compile_jsx, lower_source}`           | Um minor com `#[deprecated]`               |
| `vize_gallery`         | Experimental              | Galeria de Musea e ferramentas de documentação           | `vize_gallery::{parse_art, transform_to_csf}`               | Sem mínimo; Quebras de nota quando prático |
| `vize_tui`        | Incubação                 | Experimentos TUI                                         | `vize_tui::{RenderTree, LayoutEngine}`                 | Sem mínimo                                 |
| `vize_typechecker`         | Prévia de compatibilidade | Integrações com verificador de tipos e editor            | `vize_typechecker::{type_check_sfc, TypeChecker}`               | Uma menor com `#[deprecated]`              |
| `vize_linter`        | Prévia de compatibilidade | Integrações Linter e Oxlint                              | `vize_linter::{lint, Linter}`                             | Um minor com `#[deprecated]`               |
| `vize_incremental`   | Experimental              | Ferramentas residentes de editor e modo watch            | `vize_incremental::{ResidentDatabase, ResidentDocuments}` | Sem mínimo; Quebras de nota quando prático |
| `vize_formatter`         | Experimental              | Integrações do formatador Vue                            | `vize_formatter::{format_sfc, FormatOptions}`                 | Sem mínimo; Quebras de nota quando prático |
| `vize_language_server`       | Experimental              | Integrações de servidor de linguagem e editor            | `vize_language_server::{serve, MaestroServer}`                    | Sem mínimo; Quebras de nota quando prático |

<!-- rust-crate-support:end -->

Cada caixa também registra seu nível em `package.metadata.vize.stability`. O CI compara esses valores de metadados de
Cargo, essa tabela e o conjunto completo de caixas de publicação de lançamento, de modo que adicionar, remover ou reclassificar
uma caixa publicável não possa alterar silenciosamente o contrato.

### Interpretação do portão SemVer

`cargo-semver-checks` roda para as caixas do editor de lançamento que têm registros resolvíveis
baselines. Uma caixa aguardando sua primeira publicação, ou bloqueada em uma, se junta a essa matriz assim que sua linha de base
está disponível. Até lá, a verificação de metadados/tabela/lista de lançamento ainda se aplica.

| Tier                                                  | Interpretação de CI                                                                                                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Suporte a Alpha / Pré-visualização de compatibilidade | Uma quebra de API deve ser corrigida ou seguir a janela de decontinuação da política de suporte e carregar um marcador de quebra convencional. |
| Experimental                                          | O portão capta deriva acidental; uma quebra intencional pode usar um marcador de quebra sem janela de depreciação.                             |
| Incubação                                             | A mesma detecção se aplica, mas toda a API ou caixa pode ser substituída ou removida em qualquer versão.                                       |

Os marcadores de quebra reconhecidos pelo CI são uma `!` no título de mudança convencional ou um
`BREAKING CHANGE:` rodapés. Passar pelo portão com qualquer um dos marcadores não dispensa a janela de
de depreciação para caixas suportadas por alfa ou pré-compatibilidade.

## O que conta como estável o suficiente para o Alpha

Um pacote ou comando pode migrar para a camada suportada por alfa quando tiver:

- Caminhos de Instalação e Uso Documentados
- Cobertura de CI para build, instalação e runtime de Node suportado
- divulgue a cobertura de fumaça para os pontos de entrada publicados
- um proprietário claro para regressões e relatórios de compatibilidade
- Comportamento não suportado conhecido documentado no guia relevante

## O que ainda não foi prometido

A alpha não promete total compatibilidade com todos os casos de limite do compilador Vue, todos os layouts
gerenciadores, todas as capacidades de editor ou todas as integrações de frameworks. Quando o Vize discorda de
ferramenta oficial do Vue, trate a saída oficial como a linha base de compatibilidade, a menos que um guia do Vize
documente explicitamente um comportamento diferente. O compilador bloqueador de releases, verificação de tipos, runtime,
e superfícies de compilação Vite são nomeados na
[Vue parity matrix](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/vue-parity-matrix%2Emd).

Para o gerenciamento de segurança, veja o repositório `SECURITY.md`. Para contribuição e fluxo de trabalho fixo, veja
`CONTRIBUTING.md`.
