---
title: 安定性
description: Vize のサポート区分、互換性の方針、実験的な機能を確認する。
---

<!-- Reviewed translation; source: stability.md -->

# 安定性

Vize は v1 アルファ版を目指して開発中です。早期に導入できる機能と、変更が続く内部実装・実験的な統合を区別します。
ツールチェーン全体が本番利用に十分な状態になった、という意味ではありません。
導入判断には[本番利用の準備状況](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/production-readiness%2Emd)を、
非推奨期間やバージョンごとのサポートには[サポート方針](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/support-policy%2Emd)を参照してください。

<span id="バージョニング契約"></span>

## バージョンと互換性

安定版 v1 より前のリリースには破壊的変更が含まれる可能性があります。公開 API、CLI のフラグ、設定項目、診断コード、
生成結果に影響する変更は、リリースノートで説明します。アルファ版の互換性の方針は次のとおりです。

| 対象                                 | 方針                                                         |
| ------------------------------------ | ------------------------------------------------------------ |
| 公開パッケージ名                     | 利用できる状態を維持するか、移行方法を案内する               |
| 文書化した CLI コマンド・フラグ      | 告知のない動作変更を避ける                                   |
| 文書化した設定項目                   | リリースノートで説明する変更を除き、名前と値の形式を維持する |
| 文書化した診断コード                 | 診断の抑制や修正レポートが引き続き使える識別子を維持する     |
| Rust クレートの公開 API              | 下記の区分と非推奨期間に従う                                 |
| Rust クレートの非公開実装            | 安定版 v1 より前は、移行手順なしに変更される場合がある       |
| 生成コード・仮想 TypeScript ファイル | 正確性、互換性、性能、診断のために変更される場合がある       |

## Vue と TypeScript のバージョン

Vue と TypeScript のどのバージョンについても、サポートを終了する予定はありません。

| バージョン              | サポート                                                                                                                                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript 7.1 以降     | [Content Mapper](./guide/content-mapper.md) を推奨します。`vize check` も使えます                                                                                                                              |
| TypeScript 7.1 より前   | [`vize check`](./guide/type-checking.md#あわせて使える-vize-check) で引き続きサポートします                                                                                                                    |
| Vue 3 以降              | サポートしています                                                                                                                                                                                             |
| Vue 3 より前            | 引き続きサポートします。`vue.version` で使っている系統を選びます。各ツールの現在の対応範囲は [Vue version modes](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/vue-version-modes%2Emd) にあります |

## ランタイムサポート

公開 npm パッケージが必要とする Node.js の最低バージョンは、原則として Node 22 です。
`oxlint-plugin-vize` は `^22 || >= 24` を指定しており、Node 22 と Node 24 以降に対応します。Node 23 は検証対象に含みません。

ネイティブパッケージは macOS・Linux・Windows の x64 / arm64 向けに提供しています。

| プラットフォーム                 | 検証方法                                                                                            |
| -------------------------------- | --------------------------------------------------------------------------------------------------- |
| darwin-arm64, darwin-x64         | ホストランナーで新規インストールを検証（Node 22 と 24）                                             |
| linux-x64-gnu, linux-arm64-gnu   | ホストランナーで新規インストールを検証（Node 22 と 24）                                             |
| win32-x64-msvc, win32-arm64-msvc | ホストランナーで新規インストールを検証（Node 22 と 24）                                             |
| linux-x64-musl, linux-arm64-musl | 毎リリースでビルドし、Alpine で手動検証（[#493](https://github.com/ubugeeei-prod/vize/issues/493)） |

npm に公開する前に、リリース用 tarball をインストールし、`vize --version`、`vize check`、`@vizejs/native` の `require` / `import`、`@vizejs/vite-plugin` による `vite build` がすべて通ることを確認します。新規インストールの全体検証は毎週も実行します。

### Linux の glibc 要件 {#linux-glibc-floor}

Linux GNU 向けの成果物（`@vizejs/native-linux-{x64,arm64}-gnu` のバインディングと、エディタ拡張がダウンロードする `vize-{x86_64,aarch64}-unknown-linux-gnu` の CLI アーカイブ）は、**glibc 2.17 以降**で動作します。リリースビルドは `cargo zigbuild` でこの下限に合わせてリンクし、ビルドした ELF ファイルがより新しい glibc のシンボルバージョンを要求するとリリースが失敗します（`.x/ci/commands/github/verify-glibc-symbols.ts`）。タグを打つ前に、リリース候補を次のコンテナで実行します。

| コンテナ          | glibc | 実行内容                                                                             |
| ----------------- | ----- | ------------------------------------------------------------------------------------ |
| Amazon Linux 2023 | 2.34  | tarball のインストール、`vize --version`・`check`・`lint`・`init`・`vite build`、CLI |
| AlmaLinux 8       | 2.28  | tarball のインストール、`vize --version`・`check`・`lint`・`init`・`vite build`、CLI |
| CentOS 7          | 2.17  | x64 バインディングの読み込みと SFC のコンパイル、CLI                                 |

公式の Node.js 22 以降のビルドは glibc 2.28 を必要とするため、Node.js が動く環境ではバインディングも読み込めます（Debian 10 以降、Ubuntu 20.04 以降、RHEL / AlmaLinux / Rocky 8 以降、Amazon Linux 2023）。

**Vercel.** ビルドイメージと Node.js の Functions ランタイムは Amazon Linux 2023（glibc 2.34）で動作し、対応しています。0.777.0 までのリリースは glibc 2.35 を必要としていたため、``version `GLIBC_2.35' not found`` で失敗していました。`vize` と `@vizejs/*` をそろえて更新してください。Node.js は 22 以降を使ってください（Project Settings → Node.js Version）。古い Node.js では、パッケージマネージャーがネイティブのプラットフォームパッケージをインストールしません。

**musl.** Alpine などの musl 環境では `@vizejs/native-linux-{x64,arm64}-musl` を使います。musl 版のバインディングは glibc のプロセスでは読み込めないため、glibc 環境の代替にはなりません。

それでもバインディングを読み込めない場合、エラーには、バインディングが要求したライブラリとシンボルバージョン、システムの glibc バージョン、上記の下限が表示されます。

Rust の最低対応バージョン（MSRV）は、`Cargo.toml` の `[workspace.package].rust-version` に記載しています。
開発用の `rust-toolchain.toml` は、同じバージョンか、それより新しいバージョンを指定します。
安定版 v1 より前は MSRV を引き上げる場合があり、その際はリリースノートで案内します。
パッケージを配布する場合は、ツールチェーンの指定から推測せず、クレートの `Cargo.toml` にある `rust-version` を確認してください。

## リリースチャンネル

公開しているパッケージ、クレート、拡張機能、リリースアセットは、それぞれちょうど 1 つのリリースチャンネル、
プロダクト、オーナーに属します。チャンネルは成果物がどのプロダクトラインとして出荷されるかを示し、
下のサポート区分は現在の API の成熟度を示します。すべてのチャンネルは今も 1 つのバージョン番号で
一緒にリリースされるため、バージョンが同じでも成熟度が同じとは限りません。多くの npm パッケージは
`metadata.vize.channel` にもチャンネルを記録します。この表は `.x/support/release/product-channels.ts`
から生成されます。

この表には初回公開を準備中の成果物も含まれます。npm・JSR の記載は配布先の登録を表し、そのレジストリで公開済みであることを意味しません。

<!-- product-channels:start -->

| チャンネル | プロダクト | オーナー | 成果物 |
| --- | --- | --- | --- |
| v1 アルファ | コンパイラ（VDOM と Vapor） | `compiler/vize_atelier` | npm: `vize`, `@vizejs/native`, `@vizejs/native-darwin-arm64`, `@vizejs/native-darwin-x64`, `@vizejs/native-linux-arm64-gnu`, `@vizejs/native-linux-arm64-musl`, `@vizejs/native-linux-x64-gnu`, `@vizejs/native-linux-x64-musl`, `@vizejs/native-win32-arm64-msvc`, `@vizejs/native-win32-x64-msvc`, `@vizejs/wasm`, `@vizejs/compile`, `@vizejs/locale-ja`, `@vizejs/locale-zh`; crates.io: `vize_carton`, `vize_i18n`, `vize_ast`, `vize_parser`, `vize_semantic`, `vize_atelier_core`, `vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr`, `vize_compiler_sfc`; JSR: `@vizejs/vize`; GitHub Releases: `vize-<target>.tar.gz`, `vize-<target>.zip` |
| v1 アルファ | Vite 統合 | `integrations/@vizejs/vite-plugin` | npm: `@vizejs/vite-plugin`, `@vizejs/unplugin`; JSR: `@vizejs/vite-plugin`, `@vizejs/unplugin` |
| v1 アルファ | Nuxt 統合 | `integrations/@vizejs/nuxt` | npm: `@vizejs/nuxt`, `@vizejs/nuxt-lint-config`; JSR: `@vizejs/nuxt`, `@vizejs/nuxt-lint-config` |
| v1 アルファ | ネイティブリンター | `linter/vize_linter` | npm: `oxlint-plugin-vize`, `@vizejs/lint`; crates.io: `vize_linter`, `vize_linter_builtin_rules`, `vize_linter_rule`; JSR: `@vizejs/oxlint-plugin-vize` |
| v1 アルファ | 型チェッカーと Content Mapper | `typechecker/vize_typechecker` | npm: `@vizejs/typecheck`, `@vizejs/content-mapper`; crates.io: `vize_content_mapper_typechecker`, `vize_corsa`, `vize_typechecker`, `vize_typechecker_client`, `vize_typechecker_config`, `vize_typechecker_generator`, `vize_typechecker_projector`, `vize_typechecker_resolver`, `vize_typechecker_session` |
| v1 アルファ | LSP とエディタ拡張 | `lsp/vize_language_server` | npm: `@vizejs/lsp`, `@vizejs/typescript-vue-plugin`; crates.io: `vize_language_server`, `vize_incremental`; VS Code Marketplace: `vize`; Open VSX: `vize`; GitHub Releases: `vize.vsix`, `vize-<platform>.vsix`, `zed-vize-extension.tar.gz`, `nvim-vize-extension.tar.gz`, `vim-vize-extension.tar.gz`, `helix-vize-extension.tar.gz`, `emacs-vize-extension.tar.gz` |
| v1 アルファ | プラグイン SDK | `plugins/@vizejs/plugin-sdk` | npm: `@vizejs/plugin-sdk`; JSR: `@vizejs/plugin-sdk` |
| v1 アルファ | Glyph フォーマッタ | `formatter/vize_formatter` | npm: `@vizejs/fmt`; crates.io: `vize_formatter` |
| v1 アルファ | Musea | `musea/vize_gallery` | npm: `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/musea-nuxt`; crates.io: `vize_gallery`; JSR: `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/musea-nuxt`; VS Code Marketplace: `vize-art` |
| 開発初期 | アプリケーション基盤 | `library/runtime` | npm: `@vizejs/lib-button`, `@vizejs/lib-dialog`, `@vizejs/lib-events`, `@vizejs/lib-fetch`, `@vizejs/lib-query`, `@vizejs/lib-state`, `@vizejs/lib-validation`, `@vizejs/composable`, `@vizejs/data`, `@vizejs/router`, `@vizejs/state`, `@vizejs/devtools`; JSR: `@vizejs/composable`, `@vizejs/data`, `@vizejs/router` |
| 開発初期 | Doctor とプロジェクト解析 | `doctor/vize_doctor` | npm: `@vizejs/doctor`, `@vizejs/curator`; crates.io: `vize_doctor`, `vize_semantic_project` |
| v2 プレビュー | UI | `ui/@vizejs/ui` | npm: `@vizejs/ui`; JSR: `@vizejs/ui` |
| v2 プレビュー | Fresco | `fresco/vize_tui` | npm: `@vizejs/fresco`, `@vizejs/fresco-native`, `@vizejs/create-fresco`, `@vizejs/tui`; crates.io: `vize_tui`; JSR: `@vizejs/fresco` |
| v2 プレビュー | JSX と TSRX の方言 | `compiler/vize_compiler_jsx` | npm: `@vizejs/compile-jsx`, `@vizejs/compile-tsrx`; crates.io: `vize_compiler_jsx` |
| v2 プレビュー | ビルダー・ESLint・Prettier・Volar アダプタ | `integrations/adapters` | npm: `@vizejs/babel-plugin`, `@vizejs/rspack-plugin`, `@vizejs/turbopack-plugin`, `@vizejs/parcel-transformer`, `@vizejs/parcel-transformer-native`, `eslint-plugin-vize`, `prettier-plugin-vize`, `@vizejs/volar-plugin`; JSR: `@vizejs/babel-plugin`, `@vizejs/rspack-plugin` |
| v2 プレビュー | Davinci レベル | `davinci/levels` | crates.io: `vize_shared_lib`, `vize_shared_lib_derive`, `vize_ir_l1`, `vize_ir_l1_to_l2`, `vize_ir_l2`, `vize_ir_l2_to_l3`, `vize_ir_l3`, `vize_ir_l4` |

<!-- product-channels:end -->

## パッケージのサポート区分

| 区分                           | パッケージ                                                                                                                                                                                         | 方針                                                                                                                      |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| アルファ版対応                 | `vize`、`@vizejs/native`、`@vizejs/vite-plugin`、`@vizejs/plugin-sdk`                                                                                                                              | 早期の本番導入を対象とする。破壊的変更はリリースノートで案内する                                                          |
| アルファ版対応 | `@vizejs/locale-ja`、`@vizejs/locale-zh` | `vize`、`@vizejs/native`、`@vizejs/wasm` 向けの日本語・中国語メッセージカタログ（オプトイン）。組み込みは英語のみ。メッセージのキーと文言は同じバージョンのリリースに従う |
| 互換性プレビュー               | `@vizejs/unplugin`、`@vizejs/rspack-plugin`、`@vizejs/nuxt`、`@vizejs/nuxt-lint-config`、`@vizejs/musea-nuxt`                                                                                      | 一般的な構成での動作を想定するが、フレームワークとの互換性は変化する可能性がある                                          |
| 実験的                         | `oxlint-plugin-vize`、`@vizejs/vite-plugin-musea`、`@vizejs/musea-mcp-server`、`@vizejs/wasm`                                                                                                      | 公開済みだが、API・コマンド・生成結果・ワークフローはアルファ版の間に変わる可能性がある                                   |
| 実験的                         | `@vizejs/composable`、`@vizejs/ui`                                                                                                                                                                 | 公開ライブラリだが、API の構成と生成されるリファレンスデータは変わる可能性がある                                          |
| 実験的（ワークスペースのみ） | `@vizejs/lib-button`、`@vizejs/lib-dialog`、`@vizejs/lib-events`、`@vizejs/lib-fetch`、`@vizejs/lib-query`、`@vizejs/lib-state`、`@vizejs/lib-validation` | 機能別の Vue ソース配布。未公開。ソースをアプリへ追加し、自分の Git で保守します。 |
| 実験的                         | `@vizejs/lint`、`@vizejs/fmt`、`@vizejs/typecheck`、`@vizejs/content-mapper`、`@vizejs/compile`、`@vizejs/compile-jsx`、`@vizejs/compile-tsrx`、`@vizejs/doctor`、`@vizejs/curator`、`@vizejs/lsp` | `vize` の各機能に絞った入り口。コマンドは `vize` と同じだが、パッケージ構成と依存関係はアルファ版の間に変わる可能性がある |
| 実験的（ワークスペース内のみ） | `@vizejs/data`、`@vizejs/devtools`、`@vizejs/router`、`@vizejs/state`                                                                                                                              | リポジトリ内に実装があるが npm には未公開。レジストリからはインストールできない                                           |
| 開発初期                       | `@vizejs/fresco`、`@vizejs/tui`、`@vizejs/fresco-native`、エディター拡張                                                                                                                           | 開発と評価に使えるが、v1 アルファ版の本番対応対象には含まれない                                                           |

## Rust クレートのサポート区分

この節は crates.io から Vize のクレートを使う Rust 開発者向けです。Vue アプリの開発者は読み飛ばしてかまいません。
以下の表は、crates.io の利用者向けの互換性の方針です。Cargo メタデータで公開が許可されたクレートをすべて含みます。
初回公開の準備などでリリースが延期されているクレートも対象です。非公開のモジュールや実装の詳細には、同じ互換性を保証しません。

<!-- rust-crate-support:start -->

| クレート             | 区分             | 対象                                          | 公開 API                                                  | 削除・非推奨                                      |
| -------------------- | ---------------- | --------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------- |
| `vize_carton`        | アルファ版対応   | Vize のコンパイラ・ライブラリ開発者           | `vize_carton::{Allocator, Box, FxHashMap}`                | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_i18n`          | アルファ版対応   | Vize のメッセージを読者の言語で表示するツール | `vize_i18n::{Locale, Translator, install_catalog}`        | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_ast`        | アルファ版対応   | AST・コンパイラ統合の開発者                   | `vize_ast::{RootNode, CompilerOptions}`                | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_parser`      | アルファ版対応   | Vue テンプレートを解析するツール              | `vize_parser::{parse, Parser, Tokenizer}`               | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_semantic`       | 互換性プレビュー | 意味解析・型情報を使うツールの開発者          | `vize_semantic::{Croquis, Drawer}`                         | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_semantic_project`    | 実験的           | プロジェクト全体の解析を評価する開発者        | `vize_semantic_project::CrossFileAnalyzer`                      | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_shared_lib_derive`     | 実験的           | Davinci のダンプ形式の開発者                  | `vize_shared_lib_derive::Dump`                                    | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_doctor`        | 実験的           | アプリの状態を解析するツールの開発者          | `vize_doctor::{DoctorFinding, FindingEvidence}`           | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_ir_l3`            | 実験的           | Davinci のバックエンド実行計画の開発者        | `vize_ir_l3::{dump::Page, op, verify}`                       | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_ir_l4`            | 実験的           | ネイティブコード生成を評価する開発者          | `vize_ir_l4::{targets::dom::emit_file, module::assemble}`    | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_atelier_core`  | アルファ版対応   | Vue コンパイラのバックエンド開発者            | `vize_atelier_core::{transform, generate}`                | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_compiler_vdom`   | アルファ版対応   | VDOM コンパイラ・バンドラー統合               | `vize_compiler_vdom::compile_template`                      | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_compiler_vapor` | 実験的           | Vapor コンパイラ統合の評価                    | `vize_compiler_vapor::compile_vapor`                       | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_compiler_ssr`   | 互換性プレビュー | SSR・フレームワーク統合の開発者               | `vize_compiler_ssr::compile_ssr`                           | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_compiler_sfc`   | アルファ版対応   | SFC ツール・バンドラーの開発者                | `vize_compiler_sfc::{parse_sfc, compile_sfc}`              | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_compiler_jsx`   | 互換性プレビュー | JSX/TSX コンパイラ・ツールの開発者            | `vize_compiler_jsx::{compile_jsx, lower_source}`           | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_gallery`         | 実験的           | Musea ギャラリー・ドキュメントツール          | `vize_gallery::{parse_art, transform_to_csf}`               | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_tui`        | 開発初期         | TUI の評価                                    | `vize_tui::{RenderTree, LayoutEngine}`                 | 最低期間の保証なし                                |
| `vize_typechecker`         | 互換性プレビュー | 型チェッカー・エディター統合                  | `vize_typechecker::{type_check_sfc, TypeChecker}`               | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_typechecker_generator` | 互換性プレビュー | 生成された TypeScript を読むツールの開発者 | `vize_typechecker_generator::virtual_ts::generate_virtual_ts` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_typechecker_projector` | 互換性プレビュー | プロジェクト内の Vue ファイルを 1 つずつ検査するツール | `vize_typechecker_projector::vue_codegen::generate_vue_virtual_ts` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_typechecker_resolver` | 互換性プレビュー | プロジェクトのモジュール指定子をたどるツール | `vize_typechecker_resolver::{reachability, resolution}` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_typechecker_config` | 互換性プレビュー | TypeScript のプロジェクト設定を扱うツール | `vize_typechecker_config::{CompilerOptionsSnapshot, SourceFilePolicy}` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_typechecker_client` | 互換性プレビュー | 起動中のネイティブ型チェッカーと通信するツール | `vize_typechecker_client::lsp_client::CorsaProjectClient` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_typechecker_session` | 互換性プレビュー | エディター・チェックサーバー統合 | `vize_typechecker_session::CorsaBridge` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_content_mapper_typechecker` | 互換性プレビュー | content mapper 経由で Vue ファイルを読む TypeScript ホスト | `vize_content_mapper_typechecker::generate_vue_content_mapper_transform` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_corsa` | 互換性プレビュー | ネイティブ型チェッカーを起動するツール | `vize_corsa::{CorsaError, CorsaResult}` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_linter`        | 互換性プレビュー | リンター・Oxlint 統合                         | `vize_linter::{lint, Linter}`                             | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_linter_builtin_rules` | 互換性プレビュー | エンジンを使わずに Vize のルールを動かすツール | `vize_linter_builtin_rules::{vue, script, a11y, css}` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_linter_rule` | 互換性プレビュー | Rust でリントルールを書く人 | `vize_linter_rule::{rule, context, diagnostic, markup}` | `#[deprecated]` を付けて 1 minor release の間保持 |
| `vize_incremental`   | 実験的           | 常駐エディタ・ウォッチモードのツール          | `vize_incremental::{ResidentDatabase, ResidentDocuments}` | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_formatter`         | 実験的           | Vue フォーマッタ統合                          | `vize_formatter::{format_sfc, FormatOptions}`                 | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_language_server`       | 実験的           | 言語サーバー・エディタ統合                    | `vize_language_server::{serve, MaestroServer}`                    | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_ir_l1`            | 実験的           | 情報を保持する Vue テンプレートツールの開発者 | `vize_ir_l1::{parse, SurfaceTree}`                           | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_ir_l1_to_l2`      | 実験的           | Vue の変換・コンパイラバックエンド開発者      | `vize_ir_l1_to_l2::{lower, emit_dom}`                        | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_ir_l2`            | 実験的           | 方言に依存しないコンパイラ IR の開発者        | `vize_ir_l2::{dump::Page, op, verify}`                       | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_shared_lib`            | 実験的           | Davinci の各層・パスの開発者                  | `vize_shared_lib::{id::NodeId, side_table::SideTable}`            | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |
| `vize_ir_l2_to_l3`      | 実験的           | L2 から L3 への変換・バックエンド開発者       | `vize_ir_l2_to_l3::{lower, PartitionAnalysis}`               | 最低期間の保証なし。可能な範囲で破壊的変更を告知  |

<!-- rust-crate-support:end -->

各クレートの区分は `package.metadata.vize.stability` にも記載します。CI は Cargo メタデータ、この表、
リリース対象のクレート一覧を照合し、追加・削除・区分変更によって互換性の方針が暗黙に変わることを防ぎます。

<span id="semver-ゲートの解釈"></span>

### SemVer 検証の意味

`cargo-semver-checks` は、レジストリに比較対象のリリースがあるクレートに対して実行します。
初回公開を待つクレートは、比較対象を取得できるようになった段階で検証に加わります。
それまでも、メタデータ・サポート表・リリース一覧の照合は行います。

| 区分                             | CI での扱い                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| アルファ版対応・互換性プレビュー | API の破壊的変更を修正するか、サポート方針の非推奨期間を守り、破壊的変更の印を付ける  |
| 実験的                           | 意図しない API の変化を検出する。意図した破壊的変更は、非推奨期間なしに印を付けられる |
| 開発初期                         | 同じ検出を行うが、API やクレート全体をリリースで置き換えたり削除したりする場合がある  |

CI が認識する破壊的変更の印は、Conventional Commits のタイトルにある `!`、または `BREAKING CHANGE:` のフッターです。
印を付けても、アルファ版対応・互換性プレビューの非推奨期間は省略できません。

<span id="アルファ版にとって十分に安定しているものとは何か"></span>

## アルファ版対応に必要な条件

- インストールと使い方が文書化されている
- パッケージのビルド、インストール、対応 Node.js を CI で検証している
- 公開 API をリリース時に検証している
- 不具合や互換性の報告を担当する人がいる
- 未対応の動作が関連ガイドに明記されている

<span id="まだ約束されていないこと"></span>

## まだ保証していないこと

すべての Vue 構文、パッケージマネージャーの配置、エディター機能、フレームワークとの互換性を保証するわけではありません。
Vize のガイドが意図した違いを明記していない限り、公式の Vue ツールの結果を互換性の基準として扱ってください。
リリースを止めるコンパイラ・型チェック・ランタイム・Vite ビルドの検証項目は、
[Vue 互換性マトリックス](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/vue-parity-matrix%2Emd)にまとめています。

セキュリティ上の問題は `SECURITY.md`、開発への参加と修正の流れは `CONTRIBUTING.md` を参照してください。
