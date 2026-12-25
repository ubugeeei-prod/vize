---
title: Musea
---

<!-- Reviewed translation; source: guide/musea.md; scope: complete document -->

# Musea

> [!WARNING]
> Musea は開発を続けています。ファイル形式、API、UI の動作は変更される可能性があります。

Musea は、自分のコンポーネントをギャラリーで一覧し、状態の違いを比較・検証するためのツールです。
[すぐに使える UI の使用例](./ui/index.md)を試してから、自分のコンポーネントのバリエーションを `*.art.vue` に書きます。
カテゴリーごとに整理した使用例を、実際の Vue の状態とともに操作できます。

| 目的                                           | 使う機能                                      |
| ---------------------------------------------- | --------------------------------------------- |
| 通常・loading・disabled・エラー状態を比較する  | 名前を付けたバリエーションを持つ art ファイル |
| props とデザイントークンを確認する             | ギャラリーの props パレットとトークン画面     |
| 見た目の変更やアクセシビリティの問題を検出する | CI での `musea-vrt`                           |

- `vize_gallery` は Rust のコアです。`*.art.vue` の解析、ドキュメントと Props パレットの生成、バリエーションの自動生成、VRT データの準備を行います。
- `@vizejs/vite-plugin-musea` は、現在推奨するギャラリーと開発サーバーの利用方法です。
- `musea-vrt` は、見た目の回帰テスト、アクセシビリティ監査、スナップショットの承認・整理、art ファイルの生成に使います。

## 概要

![Musea のコンポーネントギャラリーのホーム画面](/musea-home.png)

Musea では、`*.art.vue` ファイルに Vue の構文でコンポーネントのバリアントを書きます。

## インストール

[Vite+ のインストールガイド](https://viteplus.dev/guide/install)に沿って `vp` を用意し、パッケージを追加します。

```bash
vp install -D @vizejs/vite-plugin @vizejs/vite-plugin-musea vize
```

## Vite+ で設定する

[Vite+ 連携](./vite-plus.md)を使うプロジェクトでは、既存の `plugins` に `musea()` を追加します。
ヘルパーが Vize の Vue コンパイラーを設定します。

```ts
// vite.config.ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
import { musea } from "@vizejs/vite-plugin-musea";

export default defineConfig({
  plugins: [
    musea({
      include: ["**/*.art.vue"],
      basePath: "/__musea__",
    }),
  ],
}).withVue({});
```

`@vitejs/plugin-vue` から移行するときは、その import と `vue()` を削除します。
他の Vite オプションとプラグインはルート設定に維持してください。

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
import { musea } from "@vizejs/vite-plugin-musea";

export default defineConfig({
  plugins: [musea({ include: ["**/*.art.vue"] })],
}).withVue({});
```

dev サーバーを起動して、設定した Musea のルートを開きます。

```bash
vp dev
```

```console
http://localhost:5173/__musea__
```

CLI ラッパー、静的ホスト、テストの要件は [Musea のホスティング](./musea-hosting.md) を参照してください。

## 共有構成

共有の既定値は `vite.config.*` のトップレベルの `vue.musea` にまとめます。`musea()` に直接渡したオプションが、その項目の共有設定より優先されます。専用設定は廃止したため、`vue.musea` へ移行してください。

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
import { musea } from "@vizejs/vite-plugin-musea";

export default defineConfig({
  plugins: [musea({ storybookCompat: false })],
}).withVue({
  musea: {
    include: ["src/**/*.art.vue"],
    exclude: ["node_modules/**", "dist/**"],
    basePath: "/__musea__",
    inlineArt: false,
  },
});
```

共有設定に指定できるのは `include`、`exclude`、`basePath`、`storybookCompat`、`inlineArt` です。`previewCss`、`previewSetup`、`tokensPath`、`theme`、`storybookOutDir` は `musea()` に直接渡します。

`musea-vrt` も同じ Vite 設定から `include`、`exclude`、`vrt` を読み込みます。`vrt.outDir` はスナップショットの保存先で、プラグインに渡した `vrt` の各項目が共有設定より優先されます。`vize musea new` は既定の探索規則で Art ファイルを作成し、専用設定ファイルは生成しません。

<span id="アート-ファイル"></span>

## art ファイル

```art-vue
<script setup lang="ts">
import { ref } from "vue";
import MyButton from "./MyButton.vue";

defineArtMeta({
  category: "Components",
  status: "ready",
  tags: ["button", "ui", "input"],
});

const pressed = ref(false);
</script>

<art>
  <variant name="Default" default>
    <MyButton type="button" :pressed="pressed">Click me</MyButton>
  </variant>

  <variant name="Outlined">
    <MyButton type="button" outlined :pressed="pressed">Click me</MyButton>
  </variant>
</art>
```

すべてのバリアントで共通して使われている import 済みのタグから、対象コンポーネントを推論します。そのため、通常の SFC と同じように Vue が props、emits、slots を型検査します。`defineArtMeta()` は省略でき、推論されたメタデータを上書きするときだけ使います。`title` も省略でき、対象コンポーネントの binding 名（対象を推論できない場合はファイル名）から決まります。意図的に複数のコンポーネントを組み合わせる場合は、`defineArt(MyButton, metadata?)` で対象を明示できます。

render 関数で書いたコンポーネントも、`.ts`、`.tsx`、`.js`、`.jsx` から値を import して、そのままタグとして使えます。Musea は静的に宣言された runtime `props` と `emits` を分析画面と props パネルに表示します。

<span id="暗黙の-art-対象から移行する"></span>

### 暗黙の Art 対象から移行する

このリリースでは、`defineArt()` が作っていた暗黙のコンポーネント登録と、合成された `<Self>` を廃止します。実際のコンポーネントを import してそのタグを描画することで、props、attrs、emits、slots、エディターの型を通常の Vue と同じ契約にします。

変更前:

```art-vue
<script setup lang="ts">
import Counter from "./Counter.vue";

defineArt(Counter, {
  title: "Counter",
  category: "Examples",
});
</script>

<art title="Counter">
  <variant
    name="Default"
    :args="{ initial: 0, step: 1 }"
    :attrs="{ 'aria-label': 'Counter example' }"
  >
    <Self />
  </variant>
</art>
```

変更後:

```art-vue
<script setup lang="ts">
import Counter from "./Counter.vue";

defineArtMeta({ category: "Examples" });
</script>

<art>
  <variant name="Default">
    <Counter :initial="0" :step="1" aria-label="Counter example" />
  </variant>
</art>
```

各 `.art.vue` に次の変更を適用します。

1. `<Self>` を、そのバリアントで使う import 済みのコンポーネントタグに置き換えます。
2. すべてのバリアントから対象を一意に推論できる場合は、`defineArt(Component, metadata)` を削除します。メタデータが必要なら、省略可能な `defineArtMeta(metadata)` へ移します。複数コンポーネントを意図的に組み合わせて対象が曖昧になる場合だけ、`defineArt(Target, metadata?)` を残します。
3. 廃止した文字列形式 `defineArt("./Counter.vue", ...)` は、通常のコンポーネント import に置き換えます。
4. `args`、props、fallthrough attrs をコンポーネントタグへ移します。`variant :props` と `:attrs` は生成系の互換用として残りますが、手書きでは直接 binding する API を使います。
5. 推論される binding 名またはファイル名を表示名に使う場合は、重複した `<art title>` と metadata の `title` を削除します。

変換後はギャラリーと `musea-vrt test` を実行してください。明示的な title が変わる場合は、baseline を更新する前に snapshot の識別子を確認し、[snapshot の移行ガイド](./musea-snapshots.md)に従ってください。

<span id="バリアントローカル状態"></span>

### バリアントごとの状態

ルートの `<script setup>` の状態は、デフォルトでバリアントごとに分離されます。各バリアントで別々にセットアップを実行するため、あるバリアントの ref や computed の値が、別のバリアントと共有されることはありません。

```art-vue
<script setup lang="ts">
import { computed, ref } from "vue";
import Counter from "./Counter.vue";

const count = ref(0);
const doubled = computed(() => count.value * 2);
</script>

<art>
  <variant name="Base" default>
    <Counter :count="count" />
  </variant>
  <variant name="Doubled">
    <Counter :count="doubled" />
  </variant>
</art>
```

すべてのバリアントで1つのセットアップインスタンスを共有したい場合に限り、`<script setup isolate="false">` を使ってください。

```art-vue
<script setup lang="ts" isolate="false">
import { ref } from "vue";
import Counter from "./Counter.vue";

const sharedCount = ref(0);
</script>
```

<span id="解剖学"></span>

### 構成要素

| 要素/マクロ                      | 目的                                           |
| -------------------------------- | ---------------------------------------------- |
| import 済みのコンポーネントタグ | Vue の型が付いた推論対象                       |
| `defineArtMeta(options)`         | 省略可能なギャラリーメタデータ                 |
| `defineArtMeta(...).title`       | 省略可能な表示名の上書き                       |
| `defineArtMeta(...).category`    | サイドバーのグループ化                         |
| `defineArtMeta(...).status`      | オプションのステータスバッジ                   |
| `defineArtMeta(...).tags`        | タグの検索とフィルタリング                     |
| `defineArt(component, options?)` | 対象が曖昧な Art での明示指定                  |
| `<script setup>`                 | デフォルトのバリアントローカルセットアップ状態 |
| `<script setup isolate="false">` | すべてのバリアント間でセットアップ状態を共有   |
| `<art>`                          | バリアントをまとめるルートのブロック           |
| `<variant>`                      | 名前付きコンポーネントのバリエーション         |
| `default`                        | デフォルトのバリアントをマーク                 |
| `play`                           | 型付きインタラクションテスト                   |
| `viewport`、`skip-vrt`           | オプションのビジュアルテスト設定               |

バリアントがコンポーネントの仕様の一部である場合は、art ファイルをコンポーネントの隣に置きます。

```tree
src/components/Button.vue
src/components/Button.art.vue
```

多数のコンポーネントを横断する使用例をまとめる場合や、Nuxt がコンポーネントのディレクトリを自動検出する場合は、別の `stories` または `art` ディレクトリに置きます。

```tree
src/components/Button.vue
stories/forms/Button.art.vue
stories/navigation/Menu.art.vue
```

## インラインアート

`inlineArt` を有効にすると、`<art>` ブロックを含む通常の `.vue` ファイルもギャラリーに表示できます。小さなコンポーネントとその使用例を、同じファイルにまとめたい場合に使えます。

```ts
musea({
  inlineArt: true,
});
```

インライン art の中では、`Button.vue` なら `<Button>` のように通常の SFC 名でホストコンポーネントをレンダリングします。

## ギャラリーの機能

![Musea コンポーネントの詳細 - バリアント](/musea-component.png)

Musea は次のことを実現できます。

- コンポーネントとバリアントのメタデータ表示
- Props パレットの生成
- デザイントークンの表示
- アクセシビリティチェック
- 見た目の回帰テストの補助
- 必要に応じた Storybook 互換形式の出力

## インタラクションテスト

Musea は完全に型付けされたインライン `play` 関数、高速なブラウザー runner、詳細な実行トレース、
Vitest への登録を提供します。CLI ではインタラクションテストと視覚的な回帰テストを実行でき、
失敗した操作、DOM スナップショット、スクリーンショットをギャラリーとターミナルの両方で確認できます。

<span id="小道具パレット"></span>

## Props パレット

型付きの `defineProps` と実行時のオブジェクト・配列宣言は、native の SFC メタデータから
Controls を生成します。文字列・数値・真偽値・配列・オブジェクトの既定値は JSON の型を保持し、
variant で指定した値を優先します。静的な配列・オブジェクトの factory は実行せずに読み取ります。
関数や実行が必要な既定値はコンポーネント側で保持し、代替値の捏造や式の実行は行いません。
関数 prop は読み取り専用です。

native API の `analyzeSfc(source, { filename, profile: true })` では props、emits に加えて、
descriptor 解析・共有解析・既定値の射影・Rust JSON 結果の構築の時間と実行回数を取得できます。
計測値は N-API 変換と profile 自体の構築を含みません。キャッシュはファイル名とソースの完全一致で
のみ再利用し、ソースの変更で更新します。cold 計測には `cache: false` を指定してください。
静的に扱えない既定値は `unsupported_default: true` と元の `default_source` を返し、
`default_value` を作りません。

![Musea の Props パネル](/musea-props.png)

Props パレットは、コンポーネントのメタデータと art の定義から、操作用のコントロールを推測します。

Props Controls の **Copy link** は、現在の値、追加したコントロール、削除した props、slot の内容を
共有リンクに含めます。リンクを開くと Props タブが選択され、ブラウザ内の保存値より URL の状態が
優先されます。**Reset** は現在の既定値に戻し、ほかのクエリと variant のフラグメントを保持したまま
共有状態を URL から削除します。

共有状態は Art ファイルに紐づくバージョン付き JSON です。slot は文字列として表示します。
DOM の HTML・イベントハンドラ用 props、JSON にできない値、エンコード後 24,000 文字を超える状態は
共有できません。不正な URL は理由を表示し、通常の保存値または既定値を使います。URL には公開して
よい値だけを含めてください。

Vue 3.5.41 は、名前が `__proto__` のコンポーネント prop を適用しません。この key をエディターの
データに保存できても、プレビューに適用されたことにはなりません。この prop 名は避けてください。
エディターでの明示的な拒否とリリース検証は
[#8533](https://github.com/ubugeeei-prod/vize/issues/8533) で追跡しています。

## デザイントークン

![Musea のデザイントークン](/musea-tokens.png)

`@vizejs/vite-plugin-musea` は、Style Dictionary と互換性のあるトークンファイルを読み込み、ギャラリーの UI に表示できます。

```ts
musea({
  tokensPath: "src/tokens.json",
});
```

<span id="構成をプレビューする"></span>

## プレビューに CSS とプラグインを追加する

プレビューにプロジェクトの CSS を読み込み、セットアップ用のコードを実行できます。

```ts
musea({
  previewCss: ["src/styles/main.css", "src/styles/musea-preview.css"],
  previewSetup: "musea.preview.ts",
});
```

`vue-i18n` や `vue-router` の導入に加え、[ブランド・テーマ・言語のグローバルコントロール](./musea-globals.md)も設定できます。

```ts
// musea.preview.ts
import type { App } from "vue";
import { createI18n } from "vue-i18n";

export default function setup(app: App) {
  app.use(
    createI18n({
      legacy: false,
      locale: "en",
      messages: {
        en: {},
      },
    }),
  );
}
```

<span id="visual-regression-testing"></span>

## 視覚的な回帰テスト

パッケージは `musea-vrt` バイナリを公開します。

```bash
vp exec musea-vrt --base-url http://localhost:5173
vp exec musea-vrt --update
vp exec musea-vrt --ci --json
vp exec musea-vrt --a11y
vp exec musea-vrt approve
vp exec musea-vrt approve "Button/*"
vp exec musea-vrt clean
```

CI では一般に、Vite サーバーを起動しておき、そのサーバーに対してスナップショットのコマンドを実行します。

```bash
vp dev --host 0.0.0.0
vp exec musea-vrt --base-url http://localhost:5173 --ci --json
```

開発サーバーを起動し、`musea-vrt --ci --json` でスナップショットを検証します。ベースラインはスナップショットのディレクトリにコミットしてください。実行後は `vrt-report.json` / `vrt-report.html` と `snapshots/current` を確認し、失敗した場合は `snapshots/diff` も確認します。

意図した変更を確認してから、`--update` で再実行するか、対象のバリアントを `approve` で承認します。art ファイルを削除した場合は `clean` を実行し、古いベースラインが検証の漏れを隠さないようにします。

`--ci` は、画像の差分やプレビュー・撮影のエラー（ルートがない、ブラウザの起動に失敗した、セレクターがタイムアウトした場合）でゼロ以外の終了コードを返します。新しいベースラインは `new` と表示されるため、初回はローカルで `--update` を実行してください。

サンプルアプリ `examples/vite-musea` には、Playwright による VRT もあります。`vp run test:vrt` / `vp run test:vrt:update` で実行できます。スナップショットは `e2e/vrt/__snapshots__`、失敗時の成果物は `e2e/vrt/test-results`、HTML レポートは `playwright-report` に保存します。GitHub Actions は失敗時にこれらをアップロードするため、ベースライン・現在の画像・差分をレビューできます。

<span id="アート-ファイルを生成する"></span>

## art ファイルを生成する

ジェネレーターを使用して、既存のコンポーネントから最初の `.art.vue` ドラフトを作成します。

```bash
vp exec musea-vrt generate src/components/Button.vue
```

生成されたファイルは、使用例を作るための下書きです。コミットする前に、バリエーション、タイトル、タグ、Props の範囲を確認してください。

<span id="ストーリーブックの出力"></span>

## Storybook 向けに出力する

Musea の art ファイルを Storybook で使う場合は、Storybook 互換の CSF 生成を有効にします。

```ts
musea({
  storybookCompat: true,
  storybookOutDir: ".storybook/stories",
});
```

## CLI ステータス

Rust CLI にも `vize musea` はありますが、現在推奨するのは Vite プラグインを使う方法です。専用のギャラリー機能が安定するまでは、Rust のサブコマンドは実験的な機能として扱ってください。

Rust のサブコマンドでは、最初の art プロジェクトを生成できます。

```bash
vize musea new
```

## 関連パッケージ

- `@vizejs/vite-plugin-musea`
- `@vizejs/musea-mcp-server`
- `vize_gallery`
