---
title: Turborepo
---

<!-- Reviewed translation; source: guide/turborepo.md -->

<span id="turborepo"></span>

# Turborepo

Vize は [Turborepo](https://turborepo.dev) と組み合わせて使えます。`vize check`、`vize lint`、`vize fmt --check` は、
ソース・設定・環境変数が同じなら同じ結果を返すため、Turbo がパッケージごとに結果をキャッシュし、
変更のないパッケージを飛ばせます。必要なタスク定義は `vize init` が書き込みます。

<span id="setting-it-up-with-vize-init"></span>

## `vize init` で設定する

モノレポ内の Vue を使う各パッケージで `vize init` を実行します。パッケージから上にたどって
（ワークスペースのルートまで）`turbo.json` が見つかると、Turborepo の機能が自動で選択され、
Vize のタスクが**ルートの** `turbo.json` に追加されます。

```bash
cd packages/web
vpx vize init
```

```console
[vize init] detected in /repo/packages/web:
  ...
  workspace:       package in ../..
  turborepo:       ../../turbo.json
[vize init] plan:
  ...
  turbo     configured adds transit, vize:check, vize:lint, vize:fmt, vize:fmt:fix to ../../turbo.json
```

- 既存のタスクは書き換えません。`turbo.json` にすでに `vize:check` があれば、その内容はそのまま残し、
  足りないタスクだけを追加します。2回目の実行では `unchanged` と表示されます。
- `turbo.json` と `turbo.jsonc` のコメントや書式は保たれます。ファイルを書き直すのではなく、エントリーを挿入します。
- Turborepo 1.x 形式の設定（`tasks` ではなく `pipeline`）は「設定されていない」と報告し、
  `npx @turbo/codemod migrate` を実行した後に貼り付けるスニペットを表示します。
- `--no-turbo` でこの手順を省略できます。`turbo.json` がない場合は既定で無効で、`--turbo` を指定すると
  ワークスペースのルートに作成します。

Vue アプリを持たないワークスペースのルートで `vize init` を実行すると、共通部分（Turborepo のタスク、
`.gitignore`、エディターの推奨設定）だけを設定し、各 Vue パッケージで実行するよう案内します。
ルートがアプリとして設定されることはありません。

<span id="the-generated-tasks"></span>

## 生成されるタスク

`turbo.json` を新しく作る場合、`vize init` は次の内容を書き込みます。

```json
{
  "$schema": "https://turborepo.dev/schema.json",
  "tasks": {
    "transit": {
      "dependsOn": ["^transit"],
      "inputs": ["$TURBO_DEFAULT$", "!.vize/**"]
    },
    "vize:check": {
      "dependsOn": ["transit"],
      "inputs": ["$TURBO_DEFAULT$", "!.vize/**", "$TURBO_ROOT$/tsconfig*.json"],
      "outputs": [],
      "env": [
        "CORSA_PATH",
        "CORSA_EXECUTABLE",
        "TSGO_PATH",
        "TSGO_EXECUTABLE",
        "TSRS_PATH",
        "TSRS_EXECUTABLE",
        "VIZE_CHECKERS",
        "VIZE_CHECK_SHARE_DECLARATIONS",
        "VIZE_RUNTIME_NODE_MODULES",
        "VIZE_VUE_PACKAGE",
        "VIZE_VUE_NAMESPACE_PACKAGE",
        "VIZE_VUE_RUNTIME_DOM_PACKAGE",
        "VIZE_VITE_PACKAGE",
        "NODE_PATH",
        "NAPI_RS_FORCE_WASI",
        "NAPI_RS_NATIVE_LIBRARY_PATH",
        "VIZE_ALLOW_NATIVE_VERSION_MISMATCH"
      ],
      "passThroughEnv": [
        "VIZE_CANON_CACHE_ROOT",
        "XDG_CACHE_HOME",
        "VIZE_CONFIG_CACHE",
        "RAYON_NUM_THREADS",
        "GOGC",
        "GOMEMLIMIT",
        "VIZE_SILENCE_CORSA_FALLBACK"
      ]
    },
    "vize:lint": {
      "dependsOn": ["transit"],
      "inputs": ["$TURBO_DEFAULT$", "!.vize/**", "$TURBO_ROOT$/tsconfig*.json"],
      "outputs": [],
      "env": [
        "CORSA_PATH",
        "CORSA_EXECUTABLE",
        "TSGO_PATH",
        "TSGO_EXECUTABLE",
        "TSRS_PATH",
        "TSRS_EXECUTABLE",
        "VIZE_CHECKERS",
        "VIZE_RUNTIME_NODE_MODULES",
        "VIZE_VUE_PACKAGE",
        "VIZE_VUE_NAMESPACE_PACKAGE",
        "VIZE_VUE_RUNTIME_DOM_PACKAGE",
        "VIZE_VITE_PACKAGE",
        "NODE_PATH",
        "NAPI_RS_FORCE_WASI",
        "NAPI_RS_NATIVE_LIBRARY_PATH",
        "VIZE_ALLOW_NATIVE_VERSION_MISMATCH"
      ],
      "passThroughEnv": [
        "VIZE_CANON_CACHE_ROOT",
        "XDG_CACHE_HOME",
        "VIZE_CONFIG_CACHE",
        "RAYON_NUM_THREADS",
        "GOGC",
        "GOMEMLIMIT",
        "VIZE_SILENCE_CORSA_FALLBACK"
      ]
    },
    "vize:fmt": {
      "inputs": ["$TURBO_DEFAULT$", "!.vize/**"],
      "outputs": [],
      "env": [
        "NODE_PATH",
        "NAPI_RS_FORCE_WASI",
        "NAPI_RS_NATIVE_LIBRARY_PATH",
        "VIZE_ALLOW_NATIVE_VERSION_MISMATCH"
      ],
      "passThroughEnv": ["XDG_CACHE_HOME", "VIZE_CONFIG_CACHE", "RAYON_NUM_THREADS"]
    },
    "vize:fmt:fix": {
      "cache": false
    }
  }
}
```

タスク名は、`vize init` が追加するパッケージのスクリプト（`vize:check`、`vize:lint`、`vize:fmt`、
`vize:fmt:fix`）と同じです。スクリプトがないパッケージは、Turbo が単に飛ばします。

既定の `vize:fmt` スクリプトは `vize fmt --check` でファイルを読むだけなので、キャッシュの対象にしています。
パッケージの `vize:fmt` がファイルを書き換える場合、`init` は `vize:fmt:fix` と同じく `"cache": false` を書き込みます。
書き込みをキャッシュから再生すると、フォーマットが実行されないためです。

`$TURBO_ROOT$/tsconfig*.json` を入力に含めると、ワークスペースのルートにある共有の `tsconfig.base.json` を変更したとき、
それを継承するすべてのパッケージのキャッシュが無効になります。`$TURBO_ROOT$` は Turborepo 2.5 以降で使えます。
ワークスペースが古い `turbo` を固定している場合、`init` はこの入力を追加しません。

<span id="why-the-transit-node"></span>

## transit ノードが必要な理由

`vize check` と型情報を使う `vize lint` は、ワークスペース内の依存パッケージのソースも読みます。
`packages/ui` から読み込んだコンポーネントは、その実際の定義を使って型チェックされます。
Turbo の既定の入力はパッケージ自身のファイルだけなので、そのままでは `packages/ui` を編集しても
`packages/web` のキャッシュが使われ続け、誤った結果になります。

`dependsOn: ["^vize:check"]` にするとハッシュは正しくなりますが、互いの結果を必要としないチェックが
順番に実行されるようになります。どのパッケージもスクリプトとして定義しない `transit` タスクを使うと、
実行順を縛らずにハッシュだけを正しくできます。Turbo は依存パッケージのソースを `transit` のハッシュに含め、
各 `vize:check` は自分のパッケージの `transit` に依存します。これは Turborepo が型チェックや lint 向けに
[並列に実行できる依存タスク](https://turborepo.dev/docs/crafting-your-repository/configuring-tasks)として紹介している方法です。

`transit` の入力からも `.vize/` を除外しているため、依存パッケージで Vize を実行しても、
その上にあるパッケージのキャッシュは無効になりません。

<span id="what-is-never-a-turbo-output"></span>

## Turbo の出力に含めてはいけないもの

キャッシュする Vize のタスクはすべて `outputs: []` を指定しています。Turbo はログをキャッシュし、
診断結果はそのログから再生されます。次のパスは出力に**追加しないでください**。

| パス                 | 理由                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------- |
| `.vize/`             | 型情報を使う lint とチェックのセッション状態。作成したマシンと作業ツリーに依存します   |
| `node_modules/.vize` | 設定・オーバーレイ・コンパイラーのキャッシュ。絶対パスとファイルの更新時刻を記録します |

これらを別のマシンや作業ツリーで復元すると、古い結果になります。`.vize/` はタスクの入力からも除外され、
`vize init` が最も近い `.gitignore` に `.vize/` を追加します（`.gitignore` がなければパッケージに作成します）。
そのため、Turbo の既定の入力ハッシュやレビューに影響しません。

Vize がファイルを探索するときは `.turbo/` と `.vize/` ディレクトリを飛ばすため、Turbo のログが
フォーマット・lint・型チェックの対象になることはありません。ディレクトリを明示的に指定した場合は対象になります。

<span id="environment-variables"></span>

## 環境変数

Turborepo 2.x は厳格な環境変数モードでタスクを実行し、タスクが宣言した変数だけを渡します。
次の変数は Vize の結果を変えるため、タスクのハッシュ（`env`）に含めます。

<!-- turbo-env:hashed:start -->

| 変数                                 | タスク                                | 理由                                           |
| ------------------------------------ | ------------------------------------- | ---------------------------------------------- |
| `CORSA_PATH`                         | `vize:check`, `vize:lint`             | 使用するネイティブ TypeScript チェッカーを選ぶ |
| `CORSA_EXECUTABLE`                   | `vize:check`, `vize:lint`             | 使用するネイティブ TypeScript チェッカーを選ぶ |
| `TSGO_PATH`                          | `vize:check`, `vize:lint`             | 使用するネイティブ TypeScript チェッカーを選ぶ |
| `TSGO_EXECUTABLE`                    | `vize:check`, `vize:lint`             | 使用するネイティブ TypeScript チェッカーを選ぶ |
| `TSRS_PATH`                          | `vize:check`, `vize:lint`             | 使用する tsrs チェッカーを選ぶ                 |
| `TSRS_EXECUTABLE`                    | `vize:check`, `vize:lint`             | 使用する tsrs チェッカーを選ぶ                 |
| `VIZE_CHECKERS`                      | `vize:check`, `vize:lint`             | 実行するチェッカーを選ぶ                       |
| `VIZE_CHECK_SHARE_DECLARATIONS`      | `vize:check`                          | プログラム間での宣言の共有方法を変える         |
| `VIZE_RUNTIME_NODE_MODULES`          | `vize:check`, `vize:lint`             | Vue と Vite のランタイム型の解決元             |
| `VIZE_VUE_PACKAGE`                   | `vize:check`, `vize:lint`             | ランタイム型に使う Vue パッケージ              |
| `VIZE_VUE_NAMESPACE_PACKAGE`         | `vize:check`, `vize:lint`             | ランタイム型に使う Vue の名前空間パッケージ    |
| `VIZE_VUE_RUNTIME_DOM_PACKAGE`       | `vize:check`, `vize:lint`             | ランタイム型に使う runtime-dom パッケージ      |
| `VIZE_VITE_PACKAGE`                  | `vize:check`, `vize:lint`             | ランタイム型に使う Vite パッケージ             |
| `NODE_PATH`                          | `vize:check`, `vize:lint`, `vize:fmt` | Vite 設定を評価するときのモジュール解決        |
| `NAPI_RS_FORCE_WASI`                 | `vize:check`, `vize:lint`, `vize:fmt` | ネイティブ版の代わりに WASI 版を使う           |
| `NAPI_RS_NATIVE_LIBRARY_PATH`        | `vize:check`, `vize:lint`, `vize:fmt` | 指定したネイティブバインディングを読み込む     |
| `VIZE_ALLOW_NATIVE_VERSION_MISMATCH` | `vize:check`, `vize:lint`, `vize:fmt` | 別リリースのネイティブバインディングを許可する |

<!-- turbo-env:hashed:end -->

次の変数は読み込みますが結果を変えないため、キャッシュのキーに含めずに渡します（`passThroughEnv`）。

<!-- turbo-env:pass-through:start -->

| 変数                          | タスク                                | 理由                                           |
| ----------------------------- | ------------------------------------- | ---------------------------------------------- |
| `VIZE_CANON_CACHE_ROOT`       | `vize:check`, `vize:lint`             | チェッカーのキャッシュの場所                   |
| `XDG_CACHE_HOME`              | `vize:check`, `vize:lint`, `vize:fmt` | キャッシュの場所                               |
| `VIZE_CONFIG_CACHE`           | `vize:check`, `vize:lint`, `vize:fmt` | `0` で設定のキャッシュを無効化                 |
| `RAYON_NUM_THREADS`           | `vize:check`, `vize:lint`, `vize:fmt` | ワーカースレッド数                             |
| `GOGC`                        | `vize:check`, `vize:lint`             | ネイティブチェッカーのガベージコレクション調整 |
| `GOMEMLIMIT`                  | `vize:check`, `vize:lint`             | ネイティブチェッカーのメモリー上限             |
| `VIZE_SILENCE_CORSA_FALLBACK` | `vize:check`, `vize:lint`             | チェッカーのフォールバック通知を抑制           |

<!-- turbo-env:pass-through:end -->

`PATH`、`HOME`、`TMPDIR`、`LOCALAPPDATA`、`NODE_OPTIONS`、`NO_COLOR`、`FORCE_COLOR` など、
Turbo が常にタスクへ渡す変数は重ねて指定していません。

<span id="running"></span>

## 実行する

```bash
# すべてのパッケージを並列に実行し、変更がなければキャッシュを使う
turbo run vize:check vize:lint

# 1つのパッケージと、その依存パッケージ
turbo run vize:check --filter=web...

# 現在のブランチで影響を受けるパッケージだけ
turbo run vize:check --affected
```

変更なしで2回目を実行すると、すべてのタスクがキャッシュから再生されます（`FULL TURBO`）。
依存パッケージのコンポーネントを編集すると、それを読み込むパッケージのチェックが再実行されます。
`.vize/` 以下を変更しても、何も再実行されません。

<span id="next-steps"></span>

## 次に読むページ

- [`vize init` での導入](./init.md)：`vize init` が設定するその他の項目
- [型チェック](./type-checking.md)：`vize check` が読み込むもの
- [日常の開発ワークフロー](./workflows.md)：ローカルと CI で使うコマンド
