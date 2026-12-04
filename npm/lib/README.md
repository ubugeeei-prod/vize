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

[button](./button/README.md) と [events](./events/README.md) から実装を開始しています。
機能別の配布一覧を生成し、ローカルのソースを取得して編集・更新する経路を検証します。
新パッケージは未公開です。以下の残りの構成は設計例であり、対応済みの一覧ではありません。

```text
npm/lib/
  button/       # ボタン
  dialog/       # ダイアログとその部品
  calendar/     # カレンダー
  events/       # イベント購読・解除
  focus/        # フォーカスの制御
  storage/      # 保存・復元
  fetch/        # 通信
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

- [バンドルサイズ](../../docs/project/lib/bundle-size.md)

Source archives are built and retained by release builds. The experimental packages
are not in the automatic npm publication list yet. Before adding them, an npm
owner must complete the first publication and configure the trusted publisher
following `.github/CONTRIBUTING.md`. This keeps an uncreated package from blocking
ordinary Vize releases.
