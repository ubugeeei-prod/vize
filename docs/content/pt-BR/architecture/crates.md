---
title: Caixas
---

<!-- Generated translation; source: architecture/crates.md -->

# Referência à Caixa

> **⚠️ Trabalho em andamento:** Vize está em desenvolvimento ativo. Veja o canônico
> [Rust crate support tiers](../stability.md#rust-crate-support-tiers) antes de depender de um público
> API.

O espaço de trabalho Rust da Vize é organizado em torno de 20 caixas principais. Cada caixa possui uma faixa reutilizável para que
análise sintática, análise semântica, geração de código, linting, formatação, verificação de tipos e ferramentas
editor possam compartilhar o mesmo modelo sintácico.

## Fundação

| Caixa             | Função                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `vize_carton`     | Alocador compartilhado, strings, coleções de hash, flags, profiler, i18n e utilitários DOM/tag               |
| `vize_ast`     | AST de template compartilhado Vue, erros do compilador e opções do compilador                                |
| `vize_parser`   | Tokenizador e parser de templates Vue                                                                        |
| `vize_semantic`    | Análise semântica, rastreamento de escopo, metadados de vinculação, reatividade e assistentes virtuais de TS |
| `vize_semantic_project` | Análise semântica entre arquivos e diagnóstico em todo o projeto                                             |

## Compilação

| Caixa                | Função                                                                      |
| -------------------- | --------------------------------------------------------------------------- |
| `vize_atelier_core`  | Rotas de transformação compartilhadas e infraestrutura de geração de código |
| `vize_compiler_vdom`   | Compilação de templates orientada a VDOM                                    |
| `vize_compiler_vapor` | Compilação de modelos em modo vapor                                         |
| `vize_compiler_ssr`   | Compilação de templates de renderização no lado do servidor                 |
| `vize_compiler_sfc`   | `.vue` análise sintáctica mais orquestração de script, template e estilo    |
| `vize_compiler_jsx`   | Análise compartilhada, redução e integração de compiladores JSX/TSX         |

## Ferramentas para Desenvolvedores

| Caixa          | Função                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------ |
| `vize_linter`  | Formatação do linter e diagnóstico do Vue SFC                                              |
| `vize_formatter`   | Formatador SFC Vue                                                                         |
| `vize_typechecker`   | Verificação de tipos consciente do Vue e geração virtual de TypeScript                     |
| `vize_language_server` | Implementação do Protocolo de Servidor de Linguagem                                        |
| `vize_gallery`   | Análise sintática de arte Musea, documentação, geração de paleta, autogeração e núcleo VRT |
| `vize_inspector` | Cargas úteis do inspetor local, metadados de grafos/diferenciais e relatórios de perfil    |
| `vize_tui`  | Primitivas de UI terminal usadas por experimentos orientados a TUI                         |

## Camadas de distribuição

| Caixa          | Função                                                       |
| -------------- | ------------------------------------------------------------ |
| `vize_ffi` | Vinculações NAPI e WASM compartilhadas para consumidores JS  |
| `vize`         | CLI nativo de ferrugem mais reexportações de caixa para docs |

## Notas

- `vize_gallery` é o núcleo Rust para ferramentas artísticas de Musea. A interface da galeria e o fluxo de trabalho dev-server são
  fornecido por `@vizejs/vite-plugin-musea`.
- `vize_inspector` não é publicado. Possui artefatos de desenvolvedores locais, como cargas úteis de inspetores,
  relatórios de agentes, metadados de grafos cruzados e renderização de relatórios de perfil CLI. O perfilador de
  de baixo nível permanece em `vize_carton` porque caixas compartilhadas instrumentam seus próprios caminhos quentes.
- `vize_ffi` é a ponte de Rust para JS. Pacotes como `@vizejs/native` e
  `@vizejs/wasm` publicar suas encadernações.
  - `vize` é a caixa completa do Rust CLI no espaço de trabalho. Para a versão alfa da v1, seu canal binário público é
    GitHub Releases ou Nix, enquanto o pacote npm `vize` é o ponto de entrada suportado pelo script-package.

## Mapeamento de pacotes

| Pacote / Comando            | Caixa(s) principal(es) de ferrugem                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `vize build`                | `vize`, `vize_compiler_sfc`, `vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr` |
| `vize fmt`                  | `vize`, `vize_formatter`                                                                     |
| `vize lint`                 | `vize`, `vize_linter`                                                                    |
| `vize check`                | `vize`, `vize_typechecker`                                                                     |
| `vize inspector`            | `vize`, `vize_inspector`                                                                   |
| `vize lsp`                  | `vize`, `vize_language_server`                                                                   |
| `@vizejs/vite-plugin`       | `vize_ffi`, `vize_compiler_sfc`                                                       |
| `@vizejs/native`            | `vize_ffi`                                                                           |
| `@vizejs/wasm`              | `vize_ffi`                                                                           |
| `@vizejs/vite-plugin-musea` | `vize_gallery`, `vize_ffi`                                                             |
| `@vizejs/musea-mcp-server`  | `vize_gallery`, `vize_ffi`                                                             |
| `oxlint-plugin-vize`        | `vize_linter`, `vize_ffi`                                                            |
