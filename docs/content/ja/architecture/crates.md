---
title: クレート
---

<!-- Reviewed translation; source: architecture/crates.md; scope: complete document -->

# クレートリファレンス

コンパイラや開発ツールの機能を担当する Rust クレートを探すためのリファレンスです。
たとえば、SFC のコンパイルは `vize_compiler_sfc`、フォーマッタの変更は `vize_formatter` が入口になります。
[パッケージとの対応表](#パッケージのマッピング) で、CLI コマンドや JavaScript パッケージから担当クレートを調べられます。

クレートは `compiler/` や `linter/` のように、役割の名前のディレクトリにあります。
実験段階のレベルクレートは `next/` にあり、この表には載せていません。
v1 より前のクレート名からは、[v1 より前の名前](#v1-より前の名前) で新しい名前を探せます。
公開 Rust API に依存する前に [Rust クレートのサポート区分](../stability.md) を確認してください。
実装を変更する場合は [ソースガイド](./source-guide.md) に進んでください。

## 基盤

| クレート                | 役割                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `vize_carton`           | 共通のアロケーター、文字列、ハッシュコレクション、フラグ、プロファイラー、DOM・タグのユーティリティ       |
| `vize_i18n`             | 各ツールのメッセージカタログと、ロケールの判定                                                            |
| `vize_ast`              | 共通の Vue テンプレート AST、コンパイラのエラー、コンパイラのオプション                                   |
| `vize_parser`           | Vue テンプレートの字句解析器とパーサー                                                                    |
| `vize_semantic`         | 意味解析、スコープの追跡、バインディングのメタデータ、リアクティビティ、仮想 TS の補助処理                |
| `vize_semantic_project` | 明示的に有効化するファイル間の意味解析と、プロジェクト全体の診断                                          |
| `vize_incremental`      | 編集の間も結果を保持するクエリデータベース                                                                |

## コンパイル

| クレート              | 役割                                                             |
| --------------------- | ---------------------------------------------------------------- |
| `vize_atelier_core`   | 共通の変換処理とコード生成の基盤                                 |
| `vize_compiler_vdom`  | VDOM 向けのテンプレートのコンパイル                              |
| `vize_compiler_vapor` | Vapor モードのテンプレートのコンパイル                           |
| `vize_compiler_ssr`   | サーバーレンダリング向けのテンプレートのコンパイル               |
| `vize_compiler_sfc`   | `.vue` の解析と、スクリプト・テンプレート・スタイルの処理の連携  |
| `vize_compiler_jsx`   | 共通の JSX・TSX の解析、下位表現への変換、コンパイラへの組み込み |

## 開発者ツール

| クレート               | 役割                                                                             |
| ---------------------- | -------------------------------------------------------------------------------- |
| `vize_linter`          | Vue SFC のリンターと診断の整形                                                   |
| `vize_linter_builtin_rules` | リンターに付属するルール |
| `vize_linter_rule` | リントルールが実装し、読み取るもの |
| `vize_formatter`       | Vue SFC のフォーマッタ                                                           |
| `vize_typechecker`     | Vue のファイルとプロジェクト全体の型チェック                                     |
| `vize_language_server` | Language Server Protocol の実装                                                  |
| `vize_gallery`         | Musea art ファイルの解析、ドキュメント・パレットの生成、自動生成、VRT の中核処理 |
| `vize_inspector`       | ローカルのインスペクター用データ、グラフ・差分のメタデータ、プロファイルレポート |
| `vize_doctor`          | アプリケーション全体の健全性の診断                                               |
| `vize_tui`             | TUI の実験で使うターミナル UI の基本部品                                         |

### 型チェック

必要な部分だけを使えるように、型チェックは複数のクレートに分かれています。

| クレート                          | 役割                                                   |
| --------------------------------- | ------------------------------------------------------ |
| `vize_typechecker_config`         | `tsconfig.json` とパッケージの経路の読み取り           |
| `vize_typechecker_resolver`       | プロジェクト内のモジュール指定子の解決                 |
| `vize_typechecker_input`          | プロジェクトが選ぶファイルと読み込むファイルの一覧     |
| `vize_typechecker_generator`      | Vue コンポーネントからの TypeScript の生成             |
| `vize_typechecker_projector`      | Vue ファイル 1 つを、検査対象の TypeScript に変換      |
| `vize_corsa`                      | ネイティブの TypeScript チェッカーの検出と情報の取得   |
| `vize_typechecker_client`         | 起動中のネイティブチェッカー 1 つとの通信              |
| `vize_typechecker_session`        | 言語サーバーとチェックサーバーのためのチェッカーの常駐 |
| `vize_content_mapper_typechecker` | TypeScript が content mapper 経由で読む内容の生成      |
| `vize_content_mapper_server`      | content mapper プロトコルのサーバー                    |

## 配布・連携

| クレート              | 役割                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `vize`                | 実行ファイル `vize` と `vize-lsp`                                                                                         |
| `vize_<領域>_command` | コマンド 1 つにつき 1 クレート。`compiler` は `vize build`、`typechecker` は `vize check`。ほかに `formatter` と `linter` |
| `vize_cli_shared`     | コマンドが共通で使う設定、出力、プロファイル                                                                              |
| `vize_ffi`            | JavaScript から利用する共通の NAPI・WASM バインディング                                                                   |

## 注意事項

- `vize_gallery` は Musea art ツールの Rust 側の中核です。ギャラリー UI と開発サーバーの処理は `@vizejs/vite-plugin-musea` が提供します。
- `vize_inspector` は公開パッケージではありません。インスペクター用データ、エージェント向けレポート、ファイル間グラフのメタデータ、CLI のプロファイルレポートの描画など、ローカル開発用の成果物を担当します。共通クレート内の頻繁に実行される処理を計測するため、低レベルのプロファイラーは `vize_carton` に置きます。
- `vize_ffi` は Rust と JavaScript の橋渡しをします。`@vizejs/native` や `@vizejs/wasm` は、そのバインディングを公開するパッケージです。
- `vize` は、ワークスペース内の完全な Rust CLI クレートです。v1 alpha のバイナリは GitHub Releases または Nix で提供し、パッケージスクリプトから呼び出す入口には npm の `vize` パッケージを使います。

## パッケージのマッピング

| パッケージ・コマンド        | 主な Rust クレート                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `vize build`                | `vize_compiler_cli`, `vize_compiler_sfc`, `vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr` |
| `vize fmt`                  | `vize_formatter_cli`, `vize_formatter`                                                                     |
| `vize lint`                 | `vize_linter_cli`, `vize_linter`                                                                           |
| `vize check`                | `vize_typechecker_cli`, `vize_typechecker`                                                                 |
| `vize inspector`            | `vize`, `vize_inspector`                                                                                       |
| `vize lsp`                  | `vize`, `vize_language_server`                                                                                 |
| `vize-content-mapper`       | `vize_content_mapper_server`, `vize_content_mapper_typechecker`                                                |
| `@vizejs/vite-plugin`       | `vize_ffi`, `vize_compiler_sfc`                                                                                |
| `@vizejs/native`            | `vize_ffi`                                                                                                     |
| `@vizejs/wasm`              | `vize_ffi`                                                                                                     |
| `@vizejs/vite-plugin-musea` | `vize_gallery`, `vize_ffi`                                                                                     |
| `@vizejs/musea-mcp-server`  | `vize_gallery`, `vize_ffi`                                                                                     |
| `oxlint-plugin-vize`        | `vize_linter`, `vize_ffi`                                                                                      |

## v1 より前の名前

0.935.0 までは、クレートを別の名前で公開していました。古いクレートは crates.io に残りますが、
新しいバージョンは新しい名前だけで公開します。

| v1 より前            | v1 から                  |
| -------------------- | ------------------------ |
| `vize_relief`        | `vize_ast`               |
| `vize_armature`      | `vize_parser`            |
| `vize_croquis`       | `vize_semantic`          |
| `vize_croquis_cf`    | `vize_semantic_project`  |
| `vize_atelier_dom`   | `vize_compiler_vdom`     |
| `vize_atelier_vapor` | `vize_compiler_vapor`    |
| `vize_atelier_ssr`   | `vize_compiler_ssr`      |
| `vize_atelier_sfc`   | `vize_compiler_sfc`      |
| `vize_atelier_jsx`   | `vize_compiler_jsx`      |
| `vize_patina`        | `vize_linter`            |
| `vize_glyph`         | `vize_formatter`         |
| `vize_canon`         | `vize_typechecker`       |
| `vize_maestro`       | `vize_language_server`   |
| `vize_musea`         | `vize_gallery`           |
| `vize_fresco`        | `vize_tui`               |
| `vize_l0`            | `vize_shared_lib`        |
| `vize_l0_derive`     | `vize_shared_lib_derive` |
| `vize_l1`            | `vize_ir_l1`             |
| `vize_l2`            | `vize_ir_l2`             |
| `vize_l3`            | `vize_ir_l3`             |
| `vize_l4`            | `vize_ir_l4`  |
| `vize_l1_to_l2`      | `vize_ir_l1_to_l2`       |
| `vize_l2_to_l3`      | `vize_ir_l2_to_l3`       |
