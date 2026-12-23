---
title: TypeScript Content Mapper
---

<!-- Reviewed translation; source: guide/content-mapper.md -->

# TypeScript Content Mapper

**Vue のソースを、そのままネイティブ型チェックへ。** Vize の Rust 製 Content Mapper と
[tsrs](https://github.com/oxc-project/tsrs)、または TypeScript 7.1 を組み合わせ、script と
template を 1 つのプロジェクトとして検査します。既存の `tsconfig`、import、`.vue` を使えます。

Vue ファイルの型チェックは、この方法を推奨します。TypeScript 7.1 以降を使ってください。
[tsrs](https://github.com/oxc-project/tsrs) でも同じ `tsconfig` を実行できます。
エディターの設定は [VS Code 連携](../integrations/vscode.md)、日常の lint とフォーマットは
[静的解析](./static-analysis.md)を参照してください。

Content Mapper は、TypeScript が直接解析できない種類のファイルを型チェックするための
プラグイン機構です。[TypeScript 7.1 API ロードマップ](https://github.com/microsoft/typescript-go/issues/4830)
では、Vue が必要とする TS Server プラグインの後継として位置づけられています。最初の API は
[microsoft/typescript-go#4712](https://github.com/microsoft/typescript-go/pull/4712) で
マージされました。この開発用リポジトリは現在アーカイブされており、ネイティブ TypeScript の
開発は [microsoft/TypeScript](https://github.com/microsoft/TypeScript) で続いています。
[Content Mapper の準拠性検証ワークフロー](https://github.com/ubugeeei-prod/vize/blob/main/.github/workflows/04-content-mapper-conformance.yml)
で、このページに示すホストの正確な取得方法とビルド手順を確認できます。

Vize の Content Mapper は `vize` npm パッケージに同梱されています。対応する `tsgo` が
`vize content-mapper` を起動して `.vue` ファイルを直接検査します。ホバー、定義への移動、
名前の変更、補完、診断の位置は、元の SFC に対応づけられます。別の `.vue.ts` プロジェクトを
生成する必要はありません。

> [!NOTE]
> content mapper は外部プログラムを実行します。TypeScript 7.1 以降は
> `tsc --runExternalCode` で受け付けます。[tsrs](https://github.com/oxc-project/tsrs) も
> 同じフラグと同じ `contentMappers` の指定を受け付けます。下に示す準拠性検証のリビジョンは、
> 1 つのホストビルドを確認するためのものです。型チェックの前に非公開のコンパイラーを
> 入れる必要はありません。

## セットアップ

`vize` をインストールし、`tsconfig.json` にマッパーを指定します。

```bash
vp install -D vize
```

```json
{
  "compilerOptions": {
    "module": "preserve",
    "strict": true
  },
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"]
    }
  ],
  "include": ["src"]
}
```

外部マッパーの実行には明示的な許可が必要です。TypeScript 7.1 以降では次を実行します。

```bash
tsc --runExternalCode --noEmit -p tsconfig.json
```

tsrs は同じプロジェクトと同じフラグを使います。

```bash
vp install -D tsrs
tsrs --runExternalCode --noEmit -p tsconfig.json
```

Bun 1.5 以降では、Bun 自身の型チェッカーが同じマッパーを実行します。詳しくは [Bun のガイド](./bun.md#bun-check-での型チェック)を参照してください。

```bash
bun check --no-script --runExternalCode
```

Vize の準拠性検証は、このページで示すリビジョンのネイティブコンパイラー
`tsc/cmd/tsc` をビルドし、そのバイナリを `tsgo` として起動します。これは 1 つのホストの
確認です。日常のチェックは、上の TypeScript 7.1 または tsrs のコマンドを使います。

VS Code では、信頼されたワークスペースで Content Mapper 対応の TypeScript ホストを使うと、
Vize 拡張機能が `.vue` の対応を自動登録します。同じマッパーがエディターでも動作します。
エディターが求めるときは `js/ts.contentMappers.enabled` を有効にしてください。

### プロジェクト参照（ソリューション形式の tsconfig）

`create-vue` などのテンプレートは、ソリューション形式のルートを使います。ルートの
`tsconfig.json` 自体はファイルを持たず、`tsconfig.app.json` と `tsconfig.node.json` を参照する
だけです。`.vue` ファイルは `tsconfig.app.json` に属します。この構成では次の 2 点に注意してください。

- `contentMappers` は、`.vue` ファイルを含む参照先のプロジェクトごとに指定します。この設定は
  プロジェクト単位で、参照先のプロジェクトはルートの設定を引き継ぎません。ルートだけに書いた
  マッパーは、どの `.vue` ファイルにも適用されません。一方、`extends` による継承は効くので、
  それらのプロジェクトが継承する共通の設定ファイルに一度だけ書くこともできます。
- 型チェックはルートではなく参照先のプロジェクトに対して実行します。`"files": []` のルートは
  ファイルを 1 つも含まないため、`tsc --runExternalCode --noEmit -p tsconfig.json` は何も検査せずに
  正常終了します。

`tsconfig.app.json` の例です。

```json
{
  "extends": "@vue/tsconfig/tsconfig.dom.json",
  "include": ["env.d.ts", "src/**/*", "src/**/*.vue"],
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"]
    }
  ]
}
```

そのうえで、参照先のプロジェクトをまとめてビルドするか、アプリのプロジェクトを直接検査します。

```bash
tsc -b --runExternalCode
tsc --runExternalCode --noEmit -p tsconfig.app.json
```

[`vize check`](./cli.md#check) はこの構成でも追加の設定は不要です。各 `.vue` ファイルが
属する参照先のプロジェクトを自動で選びます。

## 対応範囲 {#coverage}

Vize は `<script>` だけでなく、コンポーネントの型契約、template 内の式、そのソース位置を
ホストの TypeScript プログラムに対応づけます。次の領域には専用の回帰テストがあります。

| 領域                        | 検査・保持する内容                                                     | 回帰テスト                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Props                       | import した型、必須 props、ジェネリクス、コールバックの文脈型          | [Props](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/props_binding.rs) · [Generics](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/quoted_generic_parameters.rs)                                                                                                                                                  |
| Slots・events・models       | slot props、イベント引数、`v-model` の prop 契約                       | [Slots](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/generic_constructor_slots.rs) · [Events](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/template_callback_event_navigation.rs) · [Models](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/template_model_props.rs) |
| Script・template のスコープ | Options API、JavaScript の `checkJs`、template refs、未使用ローカル    | [Options API](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/options_api_diagnostics.rs) · [JavaScript](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/javascript_check_js.rs)                                                                                                                                      |
| プロジェクト構成            | solution 形式の tsconfig、import した props、alias、package references | [Project references](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/solution_tsconfig_imported_props.rs) · [Aliases](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/project_contracts/aliases.rs)                                                                                                                   |
| ライブラリー配布            | 宣言出力、declaration maps、利用側から元の `.vue` への移動             | [Build・宣言テスト](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_build.rs)                                                                                                                                                                                                                                                                                       |
| エディター                  | 元ソース上の診断、補完、hover、定義への移動、rename                    | [ネイティブホストの LSP テスト](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_lsp.rs) · [VS Code の設定](../integrations/vscode.md)                                                                                                                                                                                                                               |

各リンクはテスト対象を示すもので、Vue の全機能や全ホストバージョンの動作を保証するものではありません。
[準拠性検証](https://github.com/ubugeeei-prod/vize/actions/workflows/04-content-mapper-conformance.yml)は、
このページの[プロトコル](#プロトコル)に示す正確な TypeScript ホストで CLI・build・watch・incremental・editor を検査します。
tsrs は同じマッパー設定を使いますが、バージョン、通常／`--fast` モード、エディターの動作は個別に確認します。

[vue-tsc を超える型チェック](./type-checking-beyond-vue-tsc.md)では、解決できない prop 型、
未定義の slot、ネイティブイベントの引数型など、Vize の診断がより正確になる実例を紹介しています。

<span id="published-package-acceptance"></span>

### 公開パッケージの利用者検証

公開 npm の Vize **0.855.0** を、Blacksmith の新しい Linux x64 プロジェクトへインストールして検証しました。同じ Vue 入力を、正常・型エラー2件を追加・修復の順で検査します。各ホストでエラーが元ソース上の同じ行・列に現れ、診断全文が一致し、正常・修復後には成功することを確認します。

| ホスト構成                                                                                      | Vue             | 成功した段階検証 |
| ----------------------------------------------------------------------------------------------- | --------------- | ---------------: |
| TypeScript `7.1.1-rc`、tsrs `7.1.0-rc.1` の通常・`--fast`                                       | `3.6.0-beta.10` |              9/9 |
| TypeScript `7.1.0-beta`、tsrs `0.20.1-ts7.1.0-beta` と `0.23.0-ts7.1.0-beta` の各通常・`--fast` | `3.5.44`        |            15/15 |

24件すべての生出力は、公開済み Vize **0.854.0** とも一致しました。公開 native 依存のバージョンと integrity hash も lockfile で固定しています。この固定入力でのリリース検証と、以下の実プロジェクトでのカバレッジ・性能計測は別の結果です。

[RC の Actions 証跡](https://github.com/ubugeeei-prod/vize/actions/runs/47683720633) · [Beta の Actions 証跡](https://github.com/ubugeeei-prod/vize/actions/runs/47683700974) · [正確なバージョンと診断全文](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/public-mapper-0855-acceptance.json)

### Blacksmith での性能比較

[ベンチマーク](../benchmarks.md)では compiler・linter・formatter・type checker・Vite の build と
更新・Nuxt build を掲載しています。[実プロジェクト比較](https://github.com/ubugeeei-prod/vize/actions/workflows/03-typecheck-compare.yml)では、
リビジョンを固定した Misskey・n8n・Nuxt UI・Reka UI を tsrs と Vize／Vue マッパーで検査します。

マッパーの比較では、checker のバージョン・モード・依存・対象ファイル・worker 数を揃えます。
同じ Blacksmith runner でキャッシュを分け、順番を交互に変えて繰り返し実行し、診断全体を比較してから
時間を評価します。CPU・メモリ・mapper 待機時間・生成出力量も併記します。`tsrs --fast` は両側とも
独立した設定として測ります。vue-tsc との比較は checker エンジンも異なるため、両方の構成を明記します。

公開中の型チェック結果で診断が異なる行には速度順位を付けていません。
プロジェクトの解析方法は[性能ガイド](./check-performance.md)を参照してください。

<!-- benchmark:native-checking:start -->

### 記録された checker 比較

同じ Vize マッパーを使い、checker と実行モードを比較しました。4 コーパスすべてで、全 7 回の正規化済み診断（ファイル・重要度・行・列・コード・メッセージ）が一致しました。

実プロジェクトの固定ソースとベンチマーク用依存構成を使います。未解決 import を含み、アプリ全体をインストールした結果ではありません。同じ 32-vCPU VM で各コマンドの通常の worker 方針を使い、`--fast` は別設定として全件掲載しています。worker 数を揃えた比較ではありません。各反復で checker の順番は固定し、マッパーの順番を交互に変えます。アプリのキャッシュは毎回空にし、OS キャッシュは flush していません。

Vize はソースから release モードでビルドしたネイティブアドオンを、npm の JavaScript マッパーランチャー経由で起動しています。公開パッケージのネイティブ CLI 経路を計測した値ではありません。

| Corpus (SFCs)          | Checker + Vize mapper        | Wall p50 | Process-tree CPU p50 | Largest-process RSS p50 |
| ---------------------- | ---------------------------- | -------: | -------------------: | ----------------------: |
| misskey frontend (583) | TypeScript 7.1 beta (native) |  1191 ms |               9.75 s |                 883 MiB |
| misskey frontend (583) | tsrs 0.20 · default          |   439 ms |               2.26 s |                 507 MiB |
| misskey frontend (583) | tsrs 0.20 · --fast           |   280 ms |               2.97 s |                 581 MiB |
| misskey frontend (583) | tsrs 0.23 · --fast           |   278 ms |               2.90 s |                 574 MiB |
| n8n editor-ui (1113)   | TypeScript 7.1 beta (native) |  2786 ms |              23.85 s |                2071 MiB |
| n8n editor-ui (1113)   | tsrs 0.20 · default          |  1021 ms |               5.69 s |                1059 MiB |
| n8n editor-ui (1113)   | tsrs 0.20 · --fast           |   562 ms |               6.53 s |                1111 MiB |
| n8n editor-ui (1113)   | tsrs 0.23 · --fast           |   562 ms |               6.46 s |                1105 MiB |
| nuxt/ui src (187)      | TypeScript 7.1 beta (native) |   811 ms |               6.36 s |                 668 MiB |
| nuxt/ui src (187)      | tsrs 0.20 · default          |   304 ms |               1.39 s |                 358 MiB |
| nuxt/ui src (187)      | tsrs 0.20 · --fast           |   213 ms |               2.24 s |                 491 MiB |
| nuxt/ui src (187)      | tsrs 0.23 · --fast           |   213 ms |               2.28 s |                 487 MiB |
| reka-ui core (455)     | TypeScript 7.1 beta (native) |   668 ms |               5.16 s |                 540 MiB |
| reka-ui core (455)     | tsrs 0.20 · default          |   283 ms |               1.34 s |                 302 MiB |
| reka-ui core (455)     | tsrs 0.20 · --fast           |   195 ms |               1.91 s |                 409 MiB |
| reka-ui core (455)     | tsrs 0.23 · --fast           |   194 ms |               1.92 s |                 404 MiB |

時間・CPU・RSS はそれぞれ 7 回の中央値です。RSS は最大の単一プロセスの high-water mark で、プロセスツリーの合計ではありません。速い設定が使う CPU とメモリも比較してください。

**実コードへの仕込みエラー 144 件。** TypeScript 7.1 と tsrs 0.20 `--fast` の両方で、指定位置に各診断が 1 回だけ現れ、他の診断に変化がないことを検査しました。全 Vue 機能の網羅率ではありません。tsrs 0.23 と通常モードには、この仕込み検査の結果を転用していません。

| Corpus           | TypeScript + Vize | tsrs 0.20 --fast + Vize | Collateral changes |
| ---------------- | ----------------: | ----------------------: | -----------------: |
| misskey frontend |             35/35 |                   35/35 |                  0 |
| n8n editor-ui    |             36/36 |                   36/36 |                  0 |
| nuxt/ui src      |             36/36 |                   36/36 |                  0 |
| reka-ui core     |             37/37 |                   37/37 |                  0 |

Vue マッパーと vue-tsc は参照として実行していますが、診断が異なるため速度順位に含めていません。同一ソースを 2 回配置した A/A 比較であり、Vize の変更前後の高速化を示す計測ではありません。

**2026-12-04** · `blacksmith-32vcpu-ubuntu-2404` · Node `v24.14.0` · Vize source [`9c51bffef517`](https://github.com/ubugeeei-prod/vize/commit/9c51bffef517f75d4cc92010781a633377960fc6)

TypeScript `7.1.0-beta` · tsrs `0.20.1-ts7.1.0-beta` / `0.23.0-ts7.1.0-beta` · Vue `3.5.44` · @vue/content-mapper `4.0.0-alpha.3`.

[Actions and original artifact](https://github.com/ubugeeei-prod/vize/actions/runs/47381314444) · [All 336 samples and source revisions](https://github.com/ubugeeei-prod/vize/tree/main/tools/benchmarks/results/native-vue-checking) · [Reproduce the corpus comparison](https://github.com/ubugeeei-prod/vize/blob/9c51bffef517f75d4cc92010781a633377960fc6/.github/workflows/03-typecheck-compare.yml)

<!-- benchmark:native-checking:end -->

## オプション

マッパーの設定には `options` オブジェクトを指定できます。

```json
{
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"],
      "options": { "optionsApi": false }
    }
  ]
}
```

| オプション   | デフォルト | 用途                                                              |
| ------------ | ---------- | ----------------------------------------------------------------- |
| `optionsApi` | `true`     | テンプレート内で Vue Options API のインスタンスメンバーを解決する |

不正なオプションがあっても、そのためにビルドは失敗しません。Vize は tsconfig の該当箇所に
オプションの診断（`vize1`〜`vize3`）を表示し、既定値で続行します。また、プロジェクトの
`noUnusedLocals` コンパイラーオプションに従って、`<script setup>` 内の未使用変数を報告します。

Vue の検査設定は、選択された tsconfig のトップレベルの `vueCompilerOptions` に記述します。

```json
{
  "vueCompilerOptions": {
    "checkUnknownProps": true,
    "strictCssModules": true
  }
}
```

これらの設定は既存の tsconfig の `extends` に従います。`checkUnknownProps` の既定値は
`strictTemplates`（未指定なら `false`）で、明示した `false` が優先されます。
`strictCssModules` の既定値は `false` です。Vize は設定の依存ファイルを TypeScript ホストに
返すため、継承した設定が変更された場合も生成結果を無効化できます。

## 未使用変数と文字列のテンプレート ref

Vize は、静的なテンプレート ref と同名の `<script setup>` の ref バインディングを、
実行時に使用される変数として扱います。`noUnusedLocals: true` でも、次のコンポーネントは
TS6133 を報告しません。

```vue
<script setup lang="ts">
import { ref } from "vue";

const floatingElement = ref<HTMLElement | null>(null);
</script>

<template>
  <div ref="floatingElement">preview</div>
</template>
```

Vue のインライン描画関数は、ref を登録するために setup のバインディングを読みます。
Vize はこの使用を型チェックにも反映します。`vue-tsc` 3.3.14 は、この例の `floatingElement` を
未使用として報告します。そのため、両方で `noUnusedLocals` を有効にしていても診断が異なる場合があります。

属性を `ref="otherElement"` に変更すると、`floatingElement` は未使用になり、Vize も TS6133 を
報告します。無関係な未使用変数も引き続き報告します。`v-for` 変数など、テンプレート内の
別スコープにある同名のバインディングは、setup の変数を使用したことにはなりません。
この動作は Content Mapper と `vize check` に共通です。
[報告された比較例](https://github.com/ubugeeei-prod/vize/issues/14146)も参照してください。

## テンプレートディレクティブ

`<script>` ブロックでは、通常どおり `@ts-expect-error` を使えます。テンプレート式には
TypeScript のコメントを書けないため、Vize は Vue 標準の HTML コメントによる指示を
プロトコルを通して伝えます。

```vue
<template>
  <!-- @vue-expect-error -->
  {{ count.toFixed(true) }}

  <!-- @vue-ignore -->
  {{ untypedThirdPartyValue.field }}
</template>
```

- `<!-- @vue-expect-error -->` は次のテンプレート行の TypeScript 診断を抑制し、何も
  抑制しなかった場合は `vize4: Unused '@vue-expect-error' directive` を報告します。
- `<!-- @vue-ignore -->` は診断を抑制し、未使用の指示については報告しません。

コメントの後ろに内容が続く場合、指示は同じ行の残りの部分に適用されます。
そうでなければ、空行を読み飛ばして次の行に適用されます。

SFC ブロックの直前に置いた指示は、そのブロックの開始タグ（重複した `<style module="name">` や
`generic` 属性など）に適用されます。`<!-- @vue-skip -->` はブロック全体に適用されます。

## プロトコル

Vize は現在の Content Mapper の初期化仕様に従います。番号つきの `protocolVersion` は
交渉しません。位置の符号化方式には UTF-8 を選び、プロジェクトごとに
`openProject`/`closeProject` で状態を管理します。仮想出力は `.tsx` で、TypeScript と
埋め込まれた JSX の両方を正しく解析できます。

準拠性検証では、[Content Mapper の第2段階の変更](https://github.com/microsoft/TypeScript/pull/63936)
がマージされた `microsoft/TypeScript` の正確なリビジョン
`d6c4afddb2c55f4a9dea7b59293a99a8fdea1799` から、ネイティブコンパイラーをビルドします。
パック済み npm 成果物を使って CLI・ビルドモード・LSP の全スイートを実行し、元の Vue
ファイルを指す declaration map の出力や、別にパックした利用側から `.vue` への移動も検証します。
これはそのホストの動作確認であり、公開済みのすべてのパッケージに対応するという主張ではありません。

`vize` ソースで報告される診断コード:

| コード  | 意味                                         |
| ------- | -------------------------------------------- |
| `vize1` | マッパーオプションの値がオブジェクトではない |
| `vize2` | 未知のマッパーオプション                     |
| `vize3` | マッパーオプションの型が不正                 |
| `vize4` | 未使用の `@vue-expect-error` ディレクティブ  |

## 制限事項

- Content Mapper API と、外部コードの実行を明示的に許可する設定が必要です。
  アーカイブされた開発用リポジトリは、現在の開発元ではありません。
- declaration map を求めた
  [microsoft/typescript-go#4860](https://github.com/microsoft/typescript-go/issues/4860)
  は、第2段階の変更で完了しています。Vize は検証対象のホストでマップの出力と
  パックした利用側からの移動を確認しています。他のホストは、それぞれ動作確認が必要です。
- 推奨のホストは TypeScript 7.1 以降です。tsrs でも同じマッパー設定を実行できます。
  CI で使う前に、インストールしたコンパイラーとエディターが content mapper に対応していることを
  確認してください。同梱チェッカーの [`vize check`](./cli.md#check) も引き続き使えます。
