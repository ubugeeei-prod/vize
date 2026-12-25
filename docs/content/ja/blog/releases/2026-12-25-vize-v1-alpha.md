---
title: メリークリスマス！Vize v1 alpha をリリースしました
description: ubugeeei です．Vize の v1 alpha をリリースしました．対応範囲，使ってくださっているみなさんの紹介，この 1 年の数字，v1 と v2 の話を書きます．
---

# メリークリスマス！Vize v1 alpha をリリースしました

<div class="blog-post-meta">
  <span class="blog-meta-chip">
    <span>
      <span class="blog-meta-label">公開</span>
      <span class="blog-meta-value">2026-12-25</span>
    </span>
  </span>
  <a class="blog-author-card" href="https://github.com/ubugeeei">
    <img src="https://github.com/ubugeeei.png" alt="ubugeeei" />
    <span class="blog-author-text">
      <span class="blog-meta-label">書いた人</span>
      <span class="blog-meta-value">ubugeeei</span>
    </span>
  </a>
</div>

![Vize v1 alpha. Merry Christmas.](/blog/vize-v1-alpha.webp)

みなさんこんにちは，ubugeeei です．メリークリスマス！🎄

Vize の **v1.0.0-alpha** をリリースしました．

Vize の最初のコミットは去年の 12 月 27 日なので，あさってでちょうど 1 歳になります．
ひとりで書き始めたものが，1 年で会社のプロダクトの CI でも使われるようになりました．
試して，不具合を報告してくださったみなさんのおかげです．ありがとうございます．

```bash
npm install -D vize@alpha @vizejs/vite-plugin@alpha
```

この記事では，alpha の対応範囲，使ってくださっているみなさんの紹介，この 1 年の数字，これからの予定を書きます．

## 何ができるのか

Vize は Vue のためのツールチェーンです．コンパイラ，型チェッカー，リンター，フォーマッター，言語サーバーが，
同じパーサーと解析を共有しています．まとめて使う必要はなく，必要なものだけ入れられます．

| ツール                          | Vue            | alpha での状態                                      |
| ------------------------------- | -------------- | --------------------------------------------------- |
| SFC コンパイラと Vite プラグイン | 3.x            | alpha サポート                                      |
| 〃 Vue 2.7                      | 2.7            | alpha サポート（コンパイルは Vue 本体のコンパイラ） |
| 〃 Vapor                        | 3.6 以降       | 実験的                                              |
| Nuxt モジュール                 | Nuxt 2 / 3 / 4 | 互換性プレビュー                                    |
| 型チェック（`vize check`）      | 2.7 と 3.x     | alpha サポート                                      |
| リンター（385 ルール）          | 2.7 と 3.x     | CLI は alpha サポート，Oxlint 連携は実験的          |
| フォーマッター                  | 2.7 と 3.x     | 実験的                                              |
| 言語サーバーとエディタ拡張      | 2.7 と 3.x     | 実験的                                              |
| Musea（コンポーネントギャラリー） | 2.7 と 3.x     | 実験的                                              |

macOS，Linux，Windows の x64 と arm64 で動きます．Node.js は 22 以上が必要です．

古いバージョンのサポートを終える予定はありません．TypeScript 7.1 未満なら `vize check` で，Vue 3 未満なら
`vue.version` で使っている系統を選んで，これからも使えます．TypeScript 7.1 以降なら，次に書く content mapper がおすすめです．
content mapper は `vue.version` を読まないので，Vue 2.7 では tsconfig の `vueCompilerOptions.target` に `2.7` を書いてください．

alpha なので，v1 までに破壊的変更が入ることはあります．入れるときはリリースノートに書きます．
どのパッケージをどこまで約束しているかは[安定性のページ](../../stability.md)を見てください．

## TypeScript 7.1 と Bun 1.5 が出ました

先週，Vue のツールに関わるリリースが 2 つありました．

12 月 17 日に [TypeScript 7.1](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/) が出ました．
このバージョンで content mapper が入り，`.vue` のような TypeScript ではないファイルの読み方を，外から `tsc` に渡せるようになりました．
翌日の [Bun 1.5](https://bun.com/blog/bun-v1.5) には `bun check` が入っていて，これも content mapper に対応しています．

Vize にはこの content mapper が入っています．`tsconfig.json` にこう書いておけば，`tsc` でも `tsrs` でも `bun check` でも
`.vue` の型チェックができます．

```json
{
  "contentMappers": [{ "package": "vize", "extensions": [".vue"] }]
}
```

```bash
npx tsc --runExternalCode --noEmit
npx tsrs --runExternalCode --noEmit
bun check --no-script --runExternalCode
```

create-vue のようにルートの `tsconfig.json` が `references` だけを持つ構成では，ルートはファイルを 1 つもチェックせず，
参照先のプロジェクトはルートの設定を引き継ぎません．`contentMappers` と，Vue 2.7 なら `vueCompilerOptions.target` も，
`tsconfig.app.json` かそれが `extends` するベースの設定に書き，
`tsc -b --runExternalCode` か `tsc --runExternalCode --noEmit -p tsconfig.app.json` で実行してください．
詳しくは [content mapper のガイド](../../guide/content-mapper.md)にあります．

生成した 15,000 個の SFC で測ると，`tsrs` が 1.77 秒，`tsc` が 2.55 秒，`bun check` が 3.13 秒，`vue-tsc` が 262 秒でした．
生成したコードでの数字なので，[測定条件](../../benchmarks.md)と合わせて見てください．
Bun で使う方法は[ガイド](../../guide/bun.md)に書きました．

## 使ってくださっているみなさん

### n8n

[n8n](https://github.com/n8n-io/n8n) は，フロントエンドの Vue パッケージ全体で Vize を使っています．
11 月に [ESLint から Oxlint と Vize に移行](https://github.com/n8n-io/n8n/pull/43612)して，
12 月 17 日には全部の Vue パッケージの型チェックを Vize にして [`vue-tsc` をリポジトリから外しました](https://github.com/n8n-io/n8n/pull/47800)．
TypeScript 7.1 が出た 5 日後には，[`tsc` と Vize の content mapper に切り替わっています](https://github.com/n8n-io/n8n/pull/48204)．

### Studio

miyaoka さんが「[vue-tscの壁を越える：vizeとtsrsでVueの型検査を高速化した](https://zenn.dev/studio/articles/vue-typecheck-vize-tsrs)」を書いてくださいました．
CI の型チェックのジョブが，中央値で 570 秒から 123 秒になったそうです．
記事の前に，詳しく調べた不具合の報告を 13 件いただいています．

### ANDPAD

naoki-haba さんの「[vue-tsc を tsrs + Vize に置き換えて Nuxt 4 の型チェックを高速化する](https://tech.andpad.co.jp/entry/2026/11/30/100000)」です．
CI の型チェックのステップが，中央値で 34 秒から 9.5 秒になっています．
プレリリースのツールを業務の CI に入れるときの確かめ方も書かれているので，これから試す方の参考になると思います．

### LIXIL

W さんの「[Vize × tsrsで6つのNuxtアプリの型チェックを12〜27倍速くする](https://digital.lixil.com/tech/entry/2026/12/14/170000)」です．
6 つのうち `.vue` が一番多いアプリ（244 ファイル）で，型チェックが中央値で 14.49 秒から 0.54 秒になっています（`nuxt prepare` の時間は別です）．
`vue-tsc` との差を 1 件ずつ調べて，最小の再現コードにして報告してくださいました．記事に出てくる不具合は，どれも修正済みです．
採用したのは型チェックだけで，リントとビルドを見送った理由も書かれています．

### メイツ

僕が働いている会社で，Vize を採用しています．
`vue-tsc` を tsrs と Vize に置き換えた話は[ブログ](https://eng.mates.education/blog/b-vue-typecheck-tsrs-vize-content-mapper/)に書いています．

### フロントエンド・PHP カンファレンス北海道 2026

n13u さんたちが，[カンファレンスの公式サイト](https://github.com/frontend-phpcon-do/frontend-phpcon-do-website)を Nuxt と Vize で作りました．
Vize がまだ不安定だった 6 月に，不具合を報告しながら本番まで進めてくださいました．
経緯は [n13u さんのブログ](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP)で読めます．

### Misskey と VOICEVOX

大きな OSS で試してくださっている方もいます．どちらも採用済みではなく，検証をしてもらっている段階です．

[Misskey](https://github.com/misskey-dev/misskey) では，かっこかりさんが早い時期から検証してくださっています．
コンパイラと Vite プラグインの[報告](https://github.com/ubugeeei-prod/vize/discussions/71)から始まって，今は
[型チェック](https://github.com/misskey-dev/misskey/pull/18109)と[リント](https://github.com/misskey-dev/misskey/pull/17935)の PR も出ています．

[VOICEVOX](https://github.com/VOICEVOX/voicevox) では，sevenc-nanashi さんが[エディタを Vize でビルドする実験](https://github.com/VOICEVOX/voicevox/pull/3112)をしてくださっています．
この実験で見つかったコンパイラの不具合は[報告](https://github.com/ubugeeei-prod/vize/discussions/955)にまとまっています．

### 検証記事を書いてくださったみなさん

ユニークビジョンの RyutaroYako さんは，7 月に「[TypeScript 7 時代の Vue.js ツールチェーン Vize を実プロダクトで検証した](https://zenn.dev/uniquevision/articles/4359e64b17b028)」を，
モバイルファクトリーの hayayanai さんは「[VizeでVueテンプレートのLintはできるのか？→できる](https://tech.mobilefactory.jp/entry/2026/07/16/150000)」を書いてくださいました．
どちらも足りないところまで書かれていて，参考にしています．

Elixir の [Volt](https://hexdocs.pm/volt/readme.html) のように，Vize を土台にしたツールもあります．

ほかにも使ってくださっている方がいたら，教えてください．

## この 1 年の数字

2026 年 12 月 25 日の時点の数字です．

|                    |   累計 | 直近 30 日 |
| ------------------ | -----: | ---------: |
| コミット           | 14,580 |      3,475 |
| マージした PR      | 10,344 |      1,132 |
| クローズした Issue |  3,744 |        321 |
| GitHub のリリース  |    861 |            |

僕以外に 78 人の方が Issue か PR を送ってくださいました．いただいた Issue は 780 件で，そのうち 776 件は閉じています．
コードがマージされた方は 25 人，PR は 133 件です．

![月ごとの npm ダウンロード数と GitHub スターの累計](/blog/vize-v1-alpha-growth-ja.svg)

npm の `vize` は，2 月に 2,273 回だったダウンロードが 11 月には 253,113 回になりました（CI からのダウンロードも入っています）．
GitHub のスターは 972 です．

コードは Rust が約 187 万行，TypeScript が約 101 万行です．空行とコメントは除き，テストは含みます．
テストは，同じものを二度数えずに約 5 万 2,000 件あります．Rust が約 2 万 8,000 件，TypeScript が約 2 万 4,000 件です．
テストが照らし合わせるスナップショットは約 4,900 ファイルで，実際に公開されている Vue のプロジェクト 150 個も固定して使っています．

## 支えてくださっているみなさん

[Blacksmith](https://www.blacksmith.sh/) は，CI のランナーと Testbox を提供してくださっています．
上に書いた量の PR の検査とベンチマークは，ほとんどがこの上で動いています．

Vue の作者の [Evan You](https://github.com/yyx990803) さんも，GitHub Sponsors で支援してくださっています．励みになっています．

Anthropic の [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss) と，
OpenAI の [Codex for Open Source](https://openai.com/form/codex-for-oss/)（2026 年 9 月まで）にも支援していただきました．

OSS が独立して持続可能になるのは，難しいことです．
僕の場合は，勤め先の[メイツ](https://eng.mates.education/)のおかげで，生活に十分な収入と安定があります．この課題をクリアできていることは，非常に大きいです．

[GitHub Sponsors](https://github.com/sponsors/ubugeeei) で支援してくださっているみなさんです．ありがとうございます．

kazupon, danielroe, jabelic, sisshiki1969, tsukuha, ren-yamanashi, naokihaba, serkodev,
yyx990803, hyfdev, ryoppippi, km-tr, bencodezen, odanado, aipacommander, syumai,
h-a-n-a, antfu, drumath2237, humiyan02, YuheiFUJITA, rymiyamoto, Mini-ghost, vrtmrz,
ZENRAH, RyutaroYako, mozumasu, liangmiQwQ

Issue や PR を送ってくださったみなさんです．ありがとうございます．

2nofa11, 39la, Aaron-Pool, abby-djodjonx, alexzhang1030, amir-rezaei, AndreyYolkin, Anoesj,
AntonOfTheWoods, AveSatanism, BryanLucas7, bryanlundberg, btfash-believer-1976, chan-mai, dannote, daugvinasr,
dmnlk, escaton, FLPPPPPP, Hal-Spidernight, hdiaz-tsyl, Hebilicious, HigherOrderLogic, huudev,
ifer47, IlyaSemenov, ISOR3X, itpropro, jackiealex, Jevon617, jvbianchi, kakkokari-gtyih,
kazupon, kkulebaev, ktsn, liangmiQwQ, loeffel-io, logica0419, makarasty, mergehez,
MickaelOth, Mini-ghost, miyaoka, mizchi, MrNickFury, mvanhorn, mymx2, naitokosuke,
namhtpyn, naokihaba, nglmercer, odanado, pi0, piob-io, piyota6, Prains,
Q16solver, rahInoue, riderx, Robbe95, robertmoura, ryoppippi, RyutaroYako, sevenc-nanashi,
stepanroznik, teimurjan, ty-ler, umbrella22, ushironoko, W2514, warflash, waszi,
WataruNishimura, Watermelcn, wattanx, web-dev-sam, wenxig, yamanoku

していただいたことは，まだ全員分ではないのですが，[クレジット](../../credits.md)にも書いています．

## v1 までにやること

このあとは beta，rc と進んで，安定版の v1 を出す予定です．

最優先は JS プラグインの安定化です．プロジェクト独自のルールを書きたいという要望を以前からいただいていて，
検証記事でも指摘されていました．

実際のプロジェクトでのテストも続けます．今使っているツールから乗り換えたときに困らないように，互換性を上げていきます．

Vue 3 より前のバージョンにも，すべて対応する予定です．今，十分に確認できているのは 2.7 だけです．

Oxc の Language Plugin との連携と，最適化も続けます．

## v2 の話

先の話になりますが，v2 についても書いておきます．

v2 では，davinci という新しい基盤に移行します．全部のツールが同じ中間表現を使うようにする作り直しで，
リポジトリには少しずつ入り始めています．

このタイミングで，Vize を Rust から [Lyren](https://github.com/ubugeeei-prod/lyren) に移行します．
Lyren は，僕が作っているプログラミング言語です．

理由の 1 つはビルドです．今の Vize のビルドには，時間もディスクもかなりかかります．Lyren では，まずここを改善します．
もう 1 つは，Lyren が形式検証と強い型システムを持っていることです．たとえば，範囲外を読まないことをコンパイラに証明できれば，
その分の最適化ができます．Lyren はまだ pre-alpha なので，移行は先になります．

v2 では，UI ライブラリ，メタフレームワーク，状態管理ライブラリ，ルーターも，次の世代のものを作りたいと思っています．

## どこに向かっているのか

Vize を作っているのは，すべての Vue ユーザーに良い開発環境を届けたいからです．これは最初から変わっていません．

その先として，davinci は Vue 専用にはしません．Svelte，Solid，Angular，Ripple などでも使えるようにして，
フロントエンド全体のインフラにしたいと思っています．

## おわりに

時間があれば，手元のプロジェクトで alpha を試してみてください．
動かなかったら [Issue](https://github.com/ubugeeei-prod/vize/issues/new/choose) で教えてください．小さな再現コードがあると助かります．

今年はありがとうございました．良いお年をお過ごしください．来年もよろしくお願いします．

ubugeeei
