---
title: クレート
---

<!-- Reviewed translation; source: architecture/crates.md; scope: complete document -->

# クレートリファレンス

コンパイラや開発ツールの機能を担当する Rust クレートを探すためのリファレンスです。
たとえば、SFC のコンパイルは `vize_compiler_sfc`、フォーマッタの変更は `vize_formatter` が入口になります。
[パッケージとの対応表](#パッケージのマッピング) で、CLI コマンドや JavaScript パッケージから担当クレートを調べられます。

表は製品のクレートを扱います。クレートは `compiler/` や `linter/` のように、役割の名前のディレクトリにあります。
実験段階のレベルクレートは `next/` にあります。
公開 Rust API に依存する前に [Rust クレートのサポート区分](../stability.md) を確認してください。
実装を変更する場合は [ソースガイド](./source-guide.md) に進んでください。

## 基盤

| クレート          | 役割                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| `vize_carton`     | 共通のアロケーター、文字列、ハッシュコレクション、フラグ、プロファイラー、i18n、DOM・タグのユーティリティ |
| `vize_ast`     | 共通の Vue テンプレート AST、コンパイラのエラー、コンパイラのオプション                                   |
| `vize_parser`   | Vue テンプレートの字句解析器とパーサー                                                                    |
| `vize_semantic`    | 意味解析、スコープの追跡、バインディングのメタデータ、リアクティビティ、仮想 TS の補助処理                |
| `vize_semantic_project` | 明示的に有効化するファイル間の意味解析と、プロジェクト全体の診断                                          |

## コンパイル

| クレート             | 役割                                                             |
| -------------------- | ---------------------------------------------------------------- |
| `vize_atelier_core`  | 共通の変換処理とコード生成の基盤                                 |
| `vize_compiler_vdom`   | VDOM 向けのテンプレートのコンパイル                              |
| `vize_compiler_vapor` | Vapor モードのテンプレートのコンパイル                           |
| `vize_compiler_ssr`   | サーバーレンダリング向けのテンプレートのコンパイル               |
| `vize_compiler_sfc`   | `.vue` の解析と、スクリプト・テンプレート・スタイルの処理の連携  |
| `vize_compiler_jsx`   | 共通の JSX・TSX の解析、下位表現への変換、コンパイラへの組み込み |

## 開発者ツール

| クレート       | 役割                                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| `vize_linter`  | Vue SFC のリンターと診断の整形                                                   |
| `vize_formatter`   | Vue SFC のフォーマッタ                                                           |
| `vize_typechecker`   | Vue に対応した型チェックと仮想 TypeScript の生成                                 |
| `vize_language_server` | Language Server Protocol の実装                                                  |
| `vize_gallery`   | Musea art ファイルの解析、ドキュメント・パレットの生成、自動生成、VRT の中核処理 |
| `vize_inspector` | ローカルのインスペクター用データ、グラフ・差分のメタデータ、プロファイルレポート |
| `vize_tui`  | TUI の実験で使うターミナル UI の基本部品                                         |

## 配布・連携

| クレート       | 役割                                                               |
| -------------- | ------------------------------------------------------------------ |
| `vize_ffi` | JavaScript から利用する共通の NAPI・WASM バインディング            |
| `vize`         | Rust ネイティブ CLI と、ドキュメント向けのクレートの再エクスポート |

## 注意事項

- `vize_gallery` は Musea art ツールの Rust 側の中核です。ギャラリー UI と開発サーバーの処理は `@vizejs/vite-plugin-musea` が提供します。
- `vize_inspector` は公開パッケージではありません。インスペクター用データ、エージェント向けレポート、ファイル間グラフのメタデータ、CLI のプロファイルレポートの描画など、ローカル開発用の成果物を担当します。共通クレート内の頻繁に実行される処理を計測するため、低レベルのプロファイラーは `vize_carton` に置きます。
- `vize_ffi` は Rust と JavaScript の橋渡しをします。`@vizejs/native` や `@vizejs/wasm` は、そのバインディングを公開するパッケージです。
- `vize` は、ワークスペース内の完全な Rust CLI クレートです。v1 alpha のバイナリは GitHub Releases または Nix で提供し、パッケージスクリプトから呼び出す入口には npm の `vize` パッケージを使います。

## パッケージのマッピング

| パッケージ・コマンド        | 主な Rust クレート                                                                       |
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
