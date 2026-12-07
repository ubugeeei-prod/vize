---
title: ベンチマーク
description: "Vize が時間を短縮できる処理と、まだ時間がかかる処理を実測で確認できます。人工的に生成したワークロードの結果であり、実際のアプリでは異なる場合があります。"
---

<!-- Reviewed translation; source: benchmarks.md; scope: complete document -->

# ベンチマーク

<!-- Generated from benchmark JSON. Do not edit numbers by hand. -->

Vize が時間を短縮できる処理と、まだ時間がかかる処理を実測で確認できます。人工的に生成したワークロードの結果であり、実際のアプリでは異なる場合があります。

## Linux: ツールチェーン全体

<a id="sfc-compile"></a>

記録されたコミットからビルドしています。ビルド自身が返すバージョン表記: `vize 0.474.0-dev`.

**計測日時:** 2026-12-07T04:58:47.025Z · **実行環境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

コンパイル・lint・format は両ツールの 1 thread 設定を使います。lint は記録されたルール除外を含め、ESLint Vue recommended の API と Vize ecosystem の CLI を比較しており、ルール集合と起動処理の計測範囲は異なります。ビルドは記録された計測設定を使い、Vite は標準の分割サイズではなく入力全体を 1 batch で事前コンパイルします。並列スケーリングと全設定は詳細スナップショットに残しています。移植可能なコンパイルは両ツールとも 1 thread の逐次ループです。

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-ja-light.svg" alt="Vize と既存ツールの比較" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-ja-dark.svg" alt="Vize と既存ツールの比較" width="720">
</p>

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較       |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | ---------- |
| SFC コンパイル                                        | 15,000     | @vue/compiler-sfc (1T) | 15.96s           | 3.34s       | 4.8× 高速  |
| 巨大 SFC コンパイル                                   | 1          | @vue/compiler-sfc (1T) | 174.7ms          | 35.1ms      | 5.0× 高速  |
| 巨大 SFC 型検査                                       | 1          | vue-tsc                | 2.90s            | 435.2ms     | 6.7× 高速  |
| Lint                                                  | 15,000     | eslint-plugin-vue (1T) | 97.09s           | 6.30s       | 15.4× 高速 |
| フォーマット                                          | 15,000     | Prettier CLI           | 145.89s          | 4.05s       | 36.0× 高速 |
| 型検査 (tsrs --fast + Vize Content Mapper)            | 500        | vue-tsc                | 8.08s            | 227.3ms     | 35.6× 高速 |
| Vite ビルド                                           | 1,000      | @vitejs/plugin-vue     | 1.33s            | 492.0ms     | 2.7× 高速  |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 103.7ms          | 111.8ms     | 1.1× 低速  |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 898.7ms          | 478.7ms     | 1.9× 高速  |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 643.1ms          | 319.7ms     | 2.0× 高速  |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 6.3ms            | 24.6ms      | 3.9× 低速  |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 3.9ms            | 2.5ms       | 1.6× 高速  |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.4ms            | 26.5ms      | 7.7× 低速  |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 1.00s            | 449.8ms     | 2.2× 高速  |
| Nuxt ビルド                                           | 500        | Nuxt default compiler  | 3.64s            | 3.17s       | 1.1× 高速  |
| Musea                                                 | 240        | —                      | n/a              | 113.7ms     | 比較不可   |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-ja-light.svg" alt="Vize が遅い工程も含め、計測した全工程です。各行は遅い方のツールを基準に表示しています。" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-ja-dark.svg" alt="Vize が遅い工程も含め、計測した全工程です。各行は遅い方のツールを基準に表示しています。" width="720">
</p>

比較値は、既存ツールの時間を Vize の時間で割ったものです。Vize が遅かった処理もすべて掲載しています。詳細スナップショットには、検証を通過しなかった比較ツールや、対応する既存ツールがない Musea の各段階も記録しています。

型検査の速度比は、Vue プロジェクトが実際に使っている型チェッカー vue-tsc との比較です。vue-tsc は JavaScript 版 TypeScript コンパイラを、Vize はネイティブ tsgo を動かすため、この倍率にはツールチェーン全体の差が含まれ、Vue レイヤ単体の差ではありません。Vue レイヤだけを見たい場合は、詳細スナップショットのエンジンクラス別の表で同一エンジン同士の順位を比較してください。各計測で診断処理の検証を通過していますが、ツール間で診断の対応範囲は異なります。精度の同等性や、過去の Vize からの性能改善を示す倍率ではありません。検証を通過しなかった比較ツールには、時間や順位を掲載しません。

[計測方法・全バリアント・生のサンプル](./architecture/performance-blacksmith.md)

## 型検査 · 500 SFC

全行で同じ生成 SFC、strictTemplates、埋め込みエラーの検出ゲートを使います。worker 方針は各設定の記録どおりで、worker 数と --fast を別行にしています。CPU は終了した子孫プロセスを含み、RSS は最大の単一プロセスです。プロセスツリーの合計メモリではありません。Vize check は毎回空のアプリケーションキャッシュから開始し、OS キャッシュは flush していません。一部の行で診断結果が異なります。速度比は診断結果が一致する行同士でのみ掲載します。

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-ja-light.svg" alt="型検査 · 500 SFC" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-ja-dark.svg" alt="型検査 · 500 SFC" width="720">
</p>

| コマンド / マッパー                | 設定                             | 経過時間 p50 | CPU p50 | ピーク RSS p50 | 診断数 |
| ---------------------------------- | -------------------------------- | ------------ | ------- | -------------- | ------ |
| vue-tsc                            | default                          | 8.08s        | 12.33s  | 1372 MiB       | 0      |
| Vize check (1T)                    | --servers 1, RAYON_NUM_THREADS=1 | 649.5ms      | 3.36s   | 627 MiB        | 0      |
| Vize check (max)                   | auto servers                     | 528.6ms      | 4.46s   | 152 MiB        | 0      |
| Vize check (--checkers 4)          | --checkers 4                     | 492.5ms      | 6.82s   | 199 MiB        | 0      |
| Vize check (--checkers 8)          | --checkers 8                     | 495.7ms      | 6.83s   | 311 MiB        | 0      |
| Vize check (--checkers 16)         | --checkers 16                    | 508.3ms      | 6.92s   | 551 MiB        | 0      |
| Vize check (--checkers 32)         | --checkers 32                    | 520.4ms      | 7.07s   | 997 MiB        | 0      |
| tsgo + Vize mapper                 | default                          | 271.1ms      | 1.86s   | 227 MiB        | 0      |
| tsgo + Vize mapper (--checkers 4)  | --checkers 4                     | 273.1ms      | 1.85s   | 237 MiB        | 0      |
| tsgo + Vize mapper (--checkers 8)  | --checkers 8                     | 255.5ms      | 1.80s   | 237 MiB        | 0      |
| tsgo + Vize mapper (--checkers 16) | --checkers 16                    | 253.7ms      | 2.04s   | 253 MiB        | 0      |
| tsgo + Vize mapper (--checkers 32) | --checkers 32                    | 251.5ms      | 2.09s   | 273 MiB        | 0      |
| tsgo + Vue mapper                  | default                          | 3.07s        | 6.89s   | 557 MiB        | 55     |
| tsgo + Vue mapper (--checkers 4)   | --checkers 4                     | 3.09s        | 6.88s   | 559 MiB        | 55     |
| tsgo + Vue mapper (--checkers 8)   | --checkers 8                     | 2.95s        | 7.13s   | 561 MiB        | 55     |
| tsgo + Vue mapper (--checkers 16)  | --checkers 16                    | 2.95s        | 7.75s   | 557 MiB        | 55     |
| tsgo + Vue mapper (--checkers 32)  | --checkers 32                    | 2.91s        | 9.15s   | 603 MiB        | 55     |
| tsrs + Vize mapper                 | default                          | 239.9ms      | 750.0ms | 172 MiB        | 0      |
| tsrs + Vize mapper (--fast)        | --fast                           | 227.3ms      | 800.0ms | 177 MiB        | 0      |
| tsrs + Vue mapper                  | default                          | 2.94s        | 4.73s   | 558 MiB        | 55     |
| tsrs + Vue mapper (--fast)         | --fast                           | 2.86s        | 5.06s   | 564 MiB        | 55     |

tsgo: `Version 7.1.1-rc` · tsrs: `Version 7.1.1-rc (tsrs 7.1.0-rc.1, microsoft/TypeScript@752806420946)` · @vue/content-mapper: `4.0.0-alpha.8` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[パッケージの正確なバージョン](https://github.com/ubugeeei-prod/vize/tree/65fe556597cd4335c6e915e5daa1b80f52632edf/tools/benchmarks) · [計測方法・全バリアント・生のサンプル](./architecture/performance-blacksmith.md)

## 公開 npm リリース: 移植可能なワークロード: Linux · 0.857.0

**計測日時:** 2026-12-07T04:47:44.234Z · **実行環境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較       |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | ---------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 58.0ms           | 22.1ms      | 2.6× 高速  |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 295.3ms          | 162.0ms     | 1.8× 高速  |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 106.9ms          | 110.4ms     | 1.03× 低速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 860.0ms          | 425.1ms     | 2.0× 高速  |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 590.4ms          | 283.7ms     | 2.1× 高速  |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 9.2ms            | 9.9ms       | 1.1× 低速  |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 3.6ms            | 2.2ms       | 1.7× 高速  |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.5ms            | 22.9ms      | 6.5× 低速  |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 978.4ms          | 423.7ms     | 2.3× 高速  |

## 公開 npm リリース: 移植可能なワークロード: macOS · 0.857.0

**計測日時:** 2026-12-07T04:48:17.612Z · **実行環境:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較      |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | --------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 41.5ms           | 17.4ms      | 2.4× 高速 |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 208.3ms          | 175.9ms     | 1.2× 高速 |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 61.1ms           | 68.2ms      | 1.1× 低速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 602.9ms          | 397.3ms     | 1.5× 高速 |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 383.2ms          | 275.4ms     | 1.4× 高速 |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 0.8ms            | 3.8ms       | 4.6× 低速 |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 9.8ms            | 6.1ms       | 1.6× 高速 |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 9.3ms            | 49.0ms      | 5.3× 低速 |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 600.7ms          | 416.2ms     | 1.4× 高速 |

## 公開 npm リリース: 移植可能なワークロード: Windows · 0.857.0

**計測日時:** 2026-12-07T04:48:55.514Z · **実行環境:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較      |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | --------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 139.8ms          | 25.9ms      | 5.4× 高速 |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 620.9ms          | 352.4ms     | 1.8× 高速 |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 105.7ms          | 90.1ms      | 1.2× 高速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 1.21s            | 677.4ms     | 1.8× 高速 |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 839.0ms          | 386.2ms     | 2.2× 高速 |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 17.9ms           | 23.5ms      | 1.3× 低速 |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 5.3ms            | 2.7ms       | 1.9× 高速 |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.6ms            | 30.5ms      | 8.5× 低速 |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 1.35s            | 536.0ms     | 2.5× 高速 |

## 結果の読み方

全スイートは Linux で実行します。macOS と Windows では、記載した公開 npm リリースをインストールし、移植可能なコンパイル・Vite ビルド・開発サーバーの計測のみを行います。同じ行のツール同士を比較してください。実行環境・バージョン・処理が異なる時間は直接比較できません。

開発サーバーは別々のプロセスで、空のキャッシュから起動します。変換後の SFC の import 先を要求し、Vize では ?vue&vize の URL を使います。コンポーネント編集・共有型編集・元に戻す操作のすべてで、client と SSR に最新の出力が届くことを確認してから時間を採用します。フックと出力の再配信は編集処理の別々の部分であり、ブラウザーに反映されるまでの HMR 全体の時間ではありません。

[計測方法・全バリアント・生のサンプル](./architecture/performance-blacksmith.md)
