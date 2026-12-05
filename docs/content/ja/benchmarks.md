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

**計測日時:** 2026-12-02T06:51:16.091Z · **実行環境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46826004440) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

コンパイル・lint・format は両ツールの 1 thread 設定を使います。lint は記録されたルール除外を含め、ESLint Vue recommended の API と Vize ecosystem の CLI を比較しており、ルール集合と起動処理の計測範囲は異なります。ビルドは記録された計測設定を使い、Vite は標準の分割サイズではなく入力全体を 1 batch で事前コンパイルします。並列スケーリングと全設定は詳細スナップショットに残しています。移植可能なコンパイルは両ツールとも 1 thread の逐次ループです。

各処理の時間です。短いほど高速です。バーの幅は行ごとに正規化しています。

<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/tool-comparison-ja-mobile.svg"><img src="/benchmarks/tool-comparison-ja.svg" alt="各処理の時間です。短いほど高速です。バーの幅は行ごとに正規化しています。" style="width:100%;height:auto"></picture>

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較                                               |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | -------------------------------------------------- |
| SFC コンパイル                                        | 15,000     | @vue/compiler-sfc (1T) | 15.78s           | 3.22s       | 4.9× 高速                                          |
| 巨大 SFC コンパイル                                   | 1          | @vue/compiler-sfc (1T) | 173.8ms          | 34.0ms      | 5.1× 高速                                          |
| 巨大 SFC 型検査                                       | 1          | vue-tsc                | 2.75s            | 429.1ms     | 6.4× 高速                                          |
| Lint                                                  | 15,000     | eslint-plugin-vue (1T) | 96.52s           | 6.17s       | 15.6× 高速                                         |
| フォーマット                                          | 15,000     | Prettier CLI           | 140.11s          | 3.94s       | 35.6× 高速                                         |
| 型検査                                                | 500        | vue-tsc                | 7.20s            | 498.5ms     | 診断結果が不一致のため比較不可 (450 vs 0 件の診断) |
| Vite ビルド                                           | 1,000      | @vitejs/plugin-vue     | 1.27s            | 473.3ms     | 2.7× 高速                                          |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 115.4ms          | 101.6ms     | 1.1× 高速                                          |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 879.4ms          | 438.2ms     | 2.0× 高速                                          |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 619.1ms          | 317.4ms     | 2.0× 高速                                          |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 6.5ms            | 33.3ms      | 5.1× 低速                                          |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 4.3ms            | 2.7ms       | 1.6× 高速                                          |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.5ms            | 26.0ms      | 7.4× 低速                                          |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 977.7ms          | 444.9ms     | 2.2× 高速                                          |
| Nuxt ビルド                                           | 500        | Nuxt default compiler  | 3.54s            | 3.11s       | 1.1× 高速                                          |
| Musea                                                 | 240        | —                      | n/a              | 119.8ms     | 比較不可                                           |

**Type check: 診断結果が不一致のため比較不可.** 以下は診断数 / 終了コードです。同じエンジン内でも診断結果が異なるため、時間は観測値として残し、速度比やエンジン内順位は掲載しません。エラー注入テストの成功は同等の検査を保証しません。

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

比較値は、既存ツールの時間を Vize の時間で割ったものです。Vize が遅かった処理もすべて掲載しています。詳細スナップショットには、検証を通過しなかった比較ツールや、対応する既存ツールがない Musea の各段階も記録しています。

型検査の速度比は、Vue プロジェクトが実際に使っている型チェッカー vue-tsc との比較です。vue-tsc は JavaScript 版 TypeScript コンパイラを、Vize はネイティブ tsgo を動かすため、この倍率にはツールチェーン全体の差が含まれ、Vue レイヤ単体の差ではありません。Vue レイヤだけを見たい場合は、詳細スナップショットのエンジンクラス別の表で同一エンジン同士の順位を比較してください。各計測で診断処理の検証を通過していますが、ツール間で診断の対応範囲は異なります。精度の同等性や、過去の Vize からの性能改善を示す倍率ではありません。検証を通過しなかった比較ツールには、時間や順位を掲載しません。

[計測方法・全バリアント・生のサンプル](./architecture/performance-blacksmith.md)

## 公開 npm リリース: 移植可能なワークロード: Linux · 0.830.0

**計測日時:** 2026-12-02T07:53:43.344Z · **実行環境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46835569125) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/8fee73b203d1d5f3ccead6890d1eff13bbb376a2) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較      |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | --------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 56.3ms           | 21.3ms      | 2.6× 高速 |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 297.1ms          | 156.2ms     | 1.9× 高速 |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 93.1ms           | 114.3ms     | 1.2× 低速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 837.6ms          | 433.6ms     | 1.9× 高速 |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 589.2ms          | 286.2ms     | 2.1× 高速 |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 8.4ms            | 13.8ms      | 1.6× 低速 |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 3.4ms            | 2.2ms       | 1.6× 高速 |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.6ms            | 24.0ms      | 6.6× 低速 |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 964.7ms          | 421.4ms     | 2.3× 高速 |

## 公開 npm リリース: 移植可能なワークロード: macOS · 0.830.0

**計測日時:** 2026-12-02T06:57:24.292Z · **実行環境:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46828422000) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較      |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | --------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 41.7ms           | 16.9ms      | 2.5× 高速 |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 205.7ms          | 173.4ms     | 1.2× 高速 |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 62.2ms           | 67.0ms      | 1.1× 低速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 604.9ms          | 387.2ms     | 1.6× 高速 |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 380.2ms          | 275.1ms     | 1.4× 高速 |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 0.7ms            | 4.2ms       | 6.1× 低速 |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 10.1ms           | 6.1ms       | 1.7× 高速 |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 9.2ms            | 49.1ms      | 5.3× 低速 |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 608.1ms          | 425.1ms     | 1.4× 高速 |

## 公開 npm リリース: 移植可能なワークロード: Windows · 0.830.0

**計測日時:** 2026-12-02T06:58:10.308Z · **実行環境:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46828422000) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較      |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | --------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 157.1ms          | 24.7ms      | 6.4× 高速 |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 615.0ms          | 353.3ms     | 1.7× 高速 |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 105.6ms          | 86.0ms      | 1.2× 高速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 1.26s            | 631.1ms     | 2.0× 高速 |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 838.1ms          | 399.2ms     | 2.1× 高速 |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 21.4ms           | 27.5ms      | 1.3× 低速 |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 4.9ms            | 3.3ms       | 1.5× 高速 |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.6ms            | 29.3ms      | 8.3× 低速 |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 1.40s            | 547.5ms     | 2.6× 高速 |

## 結果の読み方

全スイートは Linux で実行します。macOS と Windows では、記載した公開 npm リリースをインストールし、移植可能なコンパイル・Vite ビルド・開発サーバーの計測のみを行います。同じ行のツール同士を比較してください。実行環境・バージョン・処理が異なる時間は直接比較できません。

開発サーバーは別々のプロセスで、空のキャッシュから起動します。変換後の SFC の import 先を要求し、Vize では ?vue&vize の URL を使います。コンポーネント編集・共有型編集・元に戻す操作のすべてで、client と SSR に最新の出力が届くことを確認してから時間を採用します。フックと出力の再配信は編集処理の別々の部分であり、ブラウザーに反映されるまでの HMR 全体の時間ではありません。

[計測方法・全バリアント・生のサンプル](./architecture/performance-blacksmith.md)
