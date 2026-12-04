# 作業の引き継ぎ

2026-12-04 に、マシンを変更するため実装を区切った記録です。
全体の提供範囲の完成を示すものではありません。

## 反映した土台

- [#14362](https://github.com/ubugeeei-prod/vize/pull/14362): 旧構成の整理と配布設計。マージ済み。
- [#14363](https://github.com/ubugeeei-prod/vize/pull/14363): `button`、`events` と機能別のソース配布。マージ済み。
- [#14364](https://github.com/ubugeeei-prod/vize/pull/14364): `dialog`、`state`、`fetch`、`query`、`validation` と使用例・Art・play の取得。
  最終ソースコミットは `8e9715ad9c63862d3faedc1c5e28290d6985078e`。
  PR 側の CI は 106 件成功・19 件スキップ、未対応のレビューは 0 件。
  マージキューへ登録済みで、終了時点では未マージ。

2026-12-04 21:46 JST 時点では、キューの候補コミットは
`4276cf3f9d1dae57d00bdf8ad635070d1bcedd54`、順位は 1。
[統合 CI](https://github.com/ubugeeei-prod/vize/actions/runs/47337302119)は待機中だった。
以前の候補 `9a2ee13dd2b2b3c4bd310e5e5179f5a125e7d0b1` の成功結果とは区別する。
この状態は保存時点の記録なので、再開時は PR とキューの最新状態を取得する。
実際のマージ、統合 CI の成功、`origin/main` のソース一致は、まだ確認していない。

7 パッケージの Browser Mode は合計 92 件が成功した。
本番 ESM のサイズ制限と未使用コードの除去は 18 件が成功した。
型検査、opinionated lint、ネイティブ SFC 整形、独立した取得先での Node・Bun 実行も確認した。
配布アーカイブはまだ npm に公開していない。

## 保存したルーター

`lib/typed-navigation` は実装途中の保存用ブランチで、マージ対象の PR は作っていない。
土台の最終ソースコミットの上に、次の実装を保存した。

- `npm/lib/router/`: 名前・パラメーター・loader の戻り値を推論するルート定義、
  メモリー履歴、明示的なブラウザー履歴、guard、中止可能な loader、最新要求の優先。
- `RouterLink`、`RouterView`、組み合わせた使用例、Art、play、型推論の検証。
- 配布形式のバージョン 2: `module`、既定の取得単位、使用例だけに必要な依存。
  CLI の検証・取得・更新・削除と JSON Schema を接続した。従来の形式も読み込める。

このブランチでは 33 件の Chromium Browser Mode テストと厳密な型検査が成功した。
ルーターの 26 ファイル、土台を含めた 82 ファイルで opinionated lint の警告は 0 件。
ルーターの 8 SFC はネイティブ整形に一致し、汎用 SFC のリンクと表示部品は DOM・SSR の両方でコンパイルできた。

独立したアプリへの取得では、通常の取得が 3 単位、使用例付きが 6 単位になり、
要求していないブラウザー履歴と依存先の使用例を追加しないことを確認した。
取得したコードは Node と Bun で実行でき、利用者が編集した SFC は更新時も保持された。
ローカルの対象テストは成功しているが、以下の配布・リポジトリ統合は未完了。

## 再開時に先に行うこと

1. `main` と #14364 の実際のマージ結果を取得し、保存ブランチをその上に載せ直す。
   同じ PR のマージキューへの登録を重複させない。
2. `npm/lib/router` の workspace importer をロックファイルへ追加する。
   `tests/_fixtures/tooling/application-lib-dependencies/transition.json` 以前の履歴は変更せず、
   現在のロックファイルからの後続履歴を追加する。
   `tests/tooling/lib-dependencies.test.ts` と
   `crates/vize_canon/tests/empty_vue_star_exports/package_task_history/` の検証も更新する。
   現在は登録されたパッケージに対して importer が足りないため、この統合チェックは通らない。
3. product channel、安定性の一覧、ドキュメント、リリース時のアーカイブへルーターを接続する。
   パッケージ一覧に追加しただけで提供完了としない。
4. `tests/tooling/lib-bundle-size.test.ts` にルーターの各入口のサイズ制限と、
   ソース取得後の未使用コード除去を追加する。
5. 配布一覧・CLI・使用例付き取得・編集保持を含めて再検証し、PR の CI とマージ後の内容まで確認する。

ルートのネストしたレイアウト、action、ファイルベースのルート生成、SSR の初期状態移送は未実装。
そのほかの描画方式、認証、GraphQL、外部連携などの提供範囲も、設計文書に沿って引き続き実装する。

## ネイティブ検証での注意

通常の setup 観測器は汎用 SFC を受け付けないため、ルーター本体の 2 SFC に観測値を捏造していない。
`davinci/vize_l2/tests/fixtures/vue-setup-additions/source-router.json` は、
実際に観測できた 3 つの使用例 SFC だけを追加している。後続の corpus 検証と byte custody は再実行が必要。
これらの追加にネイティブ実装の資格判定の加点は付けていない。

全体の hydrated local-constant-binding corpus には、既存の 4 件の不一致が残っていた。
対象のローカルテスト成功を、リポジトリ全体の成功として扱わない。

## 再現の入口

依存関係の統合後、リポジトリの固定バージョンのツールを使って実行する。
SFC の整形と lint は次のコマンドが基準になる。

```sh
vize lint --no-config --preset opinionated --max-warnings 0 npm/lib
vize fmt --no-config --check 'npm/lib/**/*.vue'
node tools/commands/lib/build.ts --all
```

各パッケージの `test` は Vitest Browser Mode、`check` は `vue-tsc` を実行する。
ネイティブ CLI の取得テストは `crates/vize/src/commands/library/tests/`、
配布形式の検証は `tests/tooling/lib-source-packages.test.ts` と
`npm/ui/src/source-registry/lib-registry.test.ts`、`lib-registry-imports.test.ts` を入口にする。
このマシンの一時ディレクトリやツールへのリンクは、再開の前提にしない。
