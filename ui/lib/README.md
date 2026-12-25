# vize lib

Vue アプリのための標準ライブラリを、機能ごとの小さなパッケージで配布します。
利用者は `vize lib` で必要なソースをプロジェクトへ追加し、自分の Git で管理・拡張します。

Vue アプリの開発に必要な機能を Vize から揃えられることを目指します。
このディレクトリは、UI、Composable、状態、通信、ルーティング、認証、描画、外部連携と、
それらに必要なサーバー・ビルド処理のソースを持ちます。
各パッケージの導入、設定、使用例、検証、更新の方法を揃えます。

Runtime、Vendor、Bundler Agnostic を一貫した条件とします。
Vite は第一級の接続先とし、実行環境には Bun、配信先には Vercel も含めます。
通常の機能、サーバー専用処理、ビルド処理、環境との接続は、個別の入口から選びます。

次のソースパッケージを実装しています。すべて開発初期・未公開です。
アーカイブはこのチェックアウトから生成し、CLI でローカルのプロジェクトへ取得できます。

| パッケージ                           | 実装している入口                                                         |
| ------------------------------------ | ------------------------------------------------------------------------ |
| [button](./button/README.md)         | ネイティブボタン、無効・処理中の状態                                     |
| [dialog](./dialog/README.md)         | ネイティブダイアログ、モーダル、フォーカス、フォームによる終了           |
| [events](./events/README.md)         | 型付きのイベント購読と解除                                               |
| [state](./state/README.md)           | atom、派生値、独立したストア、まとめた通知、Vue の接続                   |
| [fetch](./fetch/README.md)           | Web HTTP、明示的なデコード、中止・期限・再試行、Vue の要求状態           |
| [query](./query/README.md)           | キャッシュ、要求の共有、無効化、回収、先行更新、mutation、SSR の状態移送 |
| [validation](./validation/README.md) | Standard Schema、入出力型、パス、非同期の検証状態                        |

```sh
node tools/commands/lib/build.ts --all
```

`--with-examples` は使用例の SFC と Art、Musea の `play` を一緒に取得します。
取得後の実装と操作テストも、そのプロジェクトで保守できます。
以下の `calendar`、`focus`、`storage` はまだ設計例です。

```text
npm/lib/
  button/       # ボタン
  dialog/       # ダイアログとその部品
  calendar/     # カレンダー
  events/       # イベント購読・解除
  focus/        # フォーカスの制御
  storage/      # 保存・復元
  fetch/        # 通信
  query/        # 要求の共有とキャッシュ
  state/        # atom とストア
  validation/   # 入出力の検証
```

この構成は分割の例です。各パッケージは `package.json`、説明、実装、テスト、使用例を持ちます。
部品や関数ごとに参照・取得できる入口を用意し、内部で全機能の入口を経由しません。
共有処理も用途を示すパッケージにし、依存の循環を作らないようにします。

`npm/lib/` 自体は全機能を配布するパッケージにはしません。
取得するアーカイブ、追加するソース、本番ビルドのサイズをそれぞれ検証します。

- [設計](../../docs/project/lib/README.md)
- [パッケージとファイルの配置](../../docs/project/lib/directories.md)
- [探してから保守するまで](../../docs/project/lib/workflow.md)
- [提供する機能](../../docs/project/lib/features.md)
- [アプリ開発のパッケージ](../../docs/project/lib/packages.md)
- [独立性と対応環境](../../docs/project/lib/portability.md)
- [API、型推論、JSDoc](../../docs/project/lib/api.md)

実装と使用例は `vize lint --preset opinionated --max-warnings 0 npm/lib` を基準にします。
props の既定値は分割代入に記述し、`withDefaults` は使いません。
SFC の整形は `vize fmt --no-config --check 'npm/lib/**/*.vue'` で確認します。
既定のネイティブ整形と opinionated lint を、どちらも CI で検証します。

- [バンドルサイズ](../../docs/project/lib/bundle-size.md)

Source archives are built and retained by release builds. The experimental packages
are not in the automatic npm publication list yet. Before adding them, an npm
owner must complete the first publication and configure the trusted publisher
following `.github/CONTRIBUTING.md`. This keeps an uncreated package from blocking
ordinary Vize releases.
