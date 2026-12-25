---
title: ソースガイド
---

<!-- Reviewed translation; source: architecture/source-guide.md; scope: complete document -->

# ソースガイド

Vize を変更するときに、担当する実装とテストを見つけるためのガイドです。
パッケージとクレートの関係は [アーキテクチャの概要](./overview.md) で確認し、
下の [クレートの入口](#クレートエントリーポイント)・[JavaScript パッケージの入口](#javascript-パッケージのエントリ-ポイント) で変更箇所を選んでください。

テンプレートの誤った診断は `vize_semantic` や `vize_linter`、エディターの応答が返らない問題は
`vize_language_server` が調査の入口です。担当を見つけたら [変更の進め方](#ワークフローの変更) に従い、
小さな再現例と検証を追加してください。

## リポジトリの構成

製品の主要な動作は Rust ワークスペースで実装し、JavaScript パッケージが配布と連携を担当します。

| パス                     | 内容                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `compiler/`              | パーサー、意味解析、SFC・VDOM・Vapor・SSR・JSX のコンパイラ。`next/` は実験段階のレベルクレート |
| `typechecker/`           | 型チェッカー、Volar プラグイン、TypeScript プラグイン                                           |
| `linter/`                | リンター、プラグイン SDK、ESLint・Oxlint・Nuxt 向けパッケージ                                   |
| `formatter/`             | フォーマッター、Prettier 向けパッケージ                                                         |
| `language_server/`       | 言語サーバーとエディター拡張                                                                    |
| `gallery/`               | コンポーネントギャラリー Musea とそのパッケージ                                                 |
| `inspector/`             | インスペクター、doctor、devtools                                                                |
| `tui/`                   | ターミナル UI の Fresco                                                                         |
| `ui/`                    | Vue の UI ライブラリと Compose ライブラリ                                                       |
| `builders/`              | Vite、Nuxt、Rspack、unplugin などのビルドツール連携                                             |
| `cli/`                   | `vize` コマンドとその npm パッケージ                                                            |
| `ffi/`                   | ネイティブと WebAssembly のバインディング                                                       |
| `shared/`                | ほかのディレクトリが使う基盤。メモリー管理、文字列、差分計算、i18n                              |
| `docs/`                  | 利用者向けドキュメント、アーキテクチャの説明、リリースノート、ドキュメントサイトのテーマ        |
| `tests/`                 | 複数のパッケージで使うフィクスチャ、実際のプロジェクト、ツールのテスト、スナップショットの管理  |
| `.x/benchmarks/scripts/` | 性能比較のスクリプトと、PR のベンチマーク予算の適用                                             |
| `.x/`                    | 製品に含めないリポジトリの自動化                                                                |

変更が複数のディレクトリにまたがる場合は、通常、利用者が目にする動作を生成する層が実装を担当します。
たとえば、npm パッケージのテストで見つかったコンパイラの出力の問題も、変更先は `compiler/` です。

## 言語パイプライン

ソースの変更は、主に次のデータの流れに沿って調べられます。

```mermaid
graph LR
    Source[".vue source"] --> Armature["vize_parser<br/>tokenize and parse"]
    Armature --> Relief["vize_ast<br/>AST and options"]
    Relief --> Croquis["vize_semantic<br/>semantic analysis"]
    Croquis --> Atelier["atelier crates<br/>compile output"]
    Croquis --> Tools["linter / type checker / language server<br/>tool features"]
    Atelier --> Vitrine["vize_ffi<br/>NAPI and WASM"]
    Vitrine --> Packages["npm packages"]
```

共通の方針は、一度解析した構文モデルを共有し、各製品が担当する動作を追加することです。

## クレートエントリーポイント

| 変更の対象                         | 調査の入口                                | 次に確認するもの                                                        |
| ---------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------- |
| テンプレートの構文解析             | `compiler/template/parser/src/lib.rs`              | パーサーのフィクスチャと、期待する AST のスナップショット               |
| AST の構造・コンパイラのオプション | `compiler/template/ast/src/lib.rs`                 | 後続のコンパイラ・lint・フォーマッタからの呼び出し                      |
| テンプレートの意味解析             | `semantic/core/src/lib.rs`            | スコープ、バインディング、リアクティビティ、仮想 TypeScript の補助処理  |
| 共通のコンパイラ処理               | `compiler/legacy/atelier_core/src/lib.rs` | 各バックエンドの atelier クレート                                       |
| クライアント用テンプレートの出力   | `compiler/template/vdom/src/lib.rs`                | 生成コードのスナップショットと、実行時のフィクスチャのテスト            |
| Vapor の出力                       | `compiler/template/vapor/src/lib.rs`               | Vapor 固有のルールと、実際のプロジェクトのフィクスチャの出力            |
| SSR の出力                         | `compiler/template/ssr/src/lib.rs`                 | SSR のスナップショット、エスケープ、ハイドレーションの動作              |
| SFC 全体の処理                     | `compiler/sfc/src/lib.rs`                 | スクリプト・テンプレート・スタイル・HMR・ソースマップの処理経路         |
| lint ルール                        | `linter/core/src/lib.rs`                | ルールのスナップショットと、各言語の診断                                |
| 型チェック                         | `typechecker/core/src/lib.rs`      | 生成する仮想 TS と `corsa-bind` の診断                                  |
| LSP の動作                         | `language_tools/server/src/lib.rs`        | サーバーのハンドラー、仮想ドキュメント、エディターの基本動作のテスト    |
| 整形                               | `formatter/core/src/lib.rs`          | 整形後の文字列を照合するスナップショット                                |
| ネイティブ・WASM バインディング    | `ffi/core/src/lib.rs`                      | npm パッケージのラッパーと、生成する型宣言                              |
| CLI の動作                         | `cli/vize/src/main.rs`                    | コマンドのモジュール、スナップショット、build・check・lint の統合テスト |

まず、各クレートの公開エントリーポイントからたどってください。多くのクレートの `lib.rs` は短く、
実際に変更する内部モジュールを再エクスポートしています。

<span id="javascript-パッケージのエントリ-ポイント"></span>

## JavaScript パッケージのエントリポイント

| パッケージ                  | ソースの入口                                                             | Rust 側との接点                                        |
| --------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------ |
| `@vizejs/vite-plugin`       | `builders/vite/src/index.ts`                                             | `vize_ffi` のバインディングを提供する `@vizejs/native` |
| `@vizejs/nuxt`              | `builders/nuxt/src/index.ts`                                             | Vite プラグインのオプションとコンポーネント連携        |
| `@vizejs/wasm`              | `vize_ffi` の WASM エクスポートから生成するパッケージ                    | `ffi/core/src/wasm`                                     |
| `@vizejs/vite-plugin-musea` | `gallery/adapters/vite-plugin/src/index.ts` と関連するパッケージのコード | バインディングで公開する `vize_gallery` の API         |
| `oxlint-plugin-vize`        | `linter/adapters/oxlint/src/index.ts`                                    | バインディングで取得する `vize_linter` の診断          |

パッケージのテストでは連携を確認し、言語の意味に関わる動作は Rust のテストで確認してください。
パッケージ側では主に、オプション、仮想モジュール、HMR、ネイティブ呼び出しが正しく接続されることを検証します。

<a id="ワークフローの変更"></a>

## 変更の進め方

1. 上の表で、変更を担当するクレートやパッケージを見つけます。
2. 動作を示す最小限のフィクスチャやスナップショットを追加します。
3. 担当箇所に絞った検証コマンドを実行します。
4. 公開する機能や連携先に影響する場合は、パッケージ、実際のプロジェクト、ブラウザ、ベンチマーク、GitHub Actions へ検証範囲を広げます。

言語処理の変更で必要な検証は [言語工学の実践](./language-engineering-practices.md) にまとめています。
クレートの役割とパッケージとの対応は [クレートリファレンス](./crates.md) を参照してください。

## ソースの長さ

手書きのソースファイルは、500 行以下を目指してください。既存の長いファイルは残っているため、
まず変更によって上限超過が増えないように判定します。上限を超える新しいファイルの追加、
上限以内のファイルを上限超過にする変更、すでに上限を超えたファイルの行数を増やす変更は避けてください。

ローカルでファイルの行数を集計するコマンドは次のとおりです。

```sh
vp run --workspace-root source:lengths
```

GitHub Actions の `test:scripts` ジョブは、同じ Rust Script ツールをチェックモードで実行し、
PR のベースコミットと比較します。生成ファイル、スナップショット、フィクスチャ、ロックファイル、
vendor の出力、カバレッジの出力、ビルドディレクトリは集計から除外します。
既存の例外を変更する場合も、関連する処理を追いやすい単位に保ってください。分割が必要なら役割の境界で分け、
小さなファイルを増やすためだけに、密接に関係する処理を切り離さないでください。

## ツールスクリプト

リポジトリの自動化では、TypeScript (`.ts`) に統一する方針です。コマンドは `.x/commands/` に、
共通の補助処理は用途に応じて `.x/support/` に置きます。

既存の Rust Script (`.rs`) や Node (`.mjs`) のスクリプトは、まだ残っています。
すべてが移行済みというわけではありません。新しい処理は TypeScript で書き、既存のスクリプトを移行するときは、
公開しているタスク名、引数、出力、呼び出し元との互換性を保ちながら進めてください。

ルートのタスクは `.x/config/vite-plus/task-commands.ts` でコマンドの呼び出しをまとめています。
既存の Rust Script には `rustTool` を使う呼び出しがあるため、対応するスクリプトを移行するまでは維持します。
利用側では、インラインコマンドではなく、安定したタスク名を使ってください。

引数の解析、JSON・テキストの変換、集計、合否判定などの小さな処理も TypeScript で書きます。
npm のライブラリ、GitHub Action SDK、Node 専用 API を使う処理も、同じ言語で扱えます。
他の JavaScript や `node --test` のテストから読み込まれるスクリプトは、移行時に呼び出し元も確認してください。

大きい処理や試行中の処理を移行するときは、先に既存の出力と動作を確認できるようにします。
言語を変えるためだけに動作まで変更したり、検証せずに CI の処理を置き換えたりしないでください。

## 生成された出力の読み取り

コンパイラやツールの変更は、生成した成果物でレビューします。次の出力を、動作の契約として扱ってください。

- テンプレートコンパイラのスナップショットは、生成する JavaScript と最適化後の構造を示します。
- lint のスナップショットは、診断の範囲、メッセージ、ルールのメタデータを示します。
- 型チェックのスナップショットは、仮想 TypeScript と、元のソース位置に対応付けた診断を示します。
- フォーマッタのスナップショットは、利用者が目にする文字列を正確に示します。
- 実際のプロジェクトのフィクスチャのスナップショットは、アプリケーション全体を引き続きビルド・実行できるかを示します。

パス、計測時間、順序、ハッシュ、ホスト固有の情報だけで出力が変わる場合は、
スナップショットを更新する前に、その情報が入る箇所を正規化してください。

## 迷ったときは

小さな変更でも、担当クレート、フィクスチャ、スナップショット、検証コマンド、必要な追加の CI 検証を
たどれるようにしてください。複数のクレートに関わる変更は、最初の共通表現から調べ、後続の層は薄いアダプターに保ちます。
