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

**計測日時:** 2026-12-06T14:14:44.313Z · **実行環境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47658407031) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

コンパイル・lint・format は両ツールの 1 thread 設定を使います。lint は記録されたルール除外を含め、ESLint Vue recommended の API と Vize ecosystem の CLI を比較しており、ルール集合と起動処理の計測範囲は異なります。ビルドは記録された計測設定を使い、Vite は標準の分割サイズではなく入力全体を 1 batch で事前コンパイルします。並列スケーリングと全設定は詳細スナップショットに残しています。移植可能なコンパイルは両ツールとも 1 thread の逐次ループです。

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-ja-light.svg" alt="Vize と既存ツールの比較" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-ja-dark.svg" alt="Vize と既存ツールの比較" width="720">
</p>

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較                                               |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | -------------------------------------------------- |
| SFC コンパイル                                        | 15,000     | @vue/compiler-sfc (1T) | 16.76s           | 3.28s       | 5.1× 高速                                          |
| 巨大 SFC コンパイル                                   | 1          | @vue/compiler-sfc (1T) | 169.0ms          | 35.2ms      | 4.8× 高速                                          |
| 巨大 SFC 型検査                                       | 1          | vue-tsc                | 2.90s            | 435.3ms     | 6.7× 高速                                          |
| Lint                                                  | 15,000     | eslint-plugin-vue (1T) | 97.46s           | 6.28s       | 15.5× 高速                                         |
| フォーマット                                          | 15,000     | Prettier CLI           | 145.13s          | 4.04s       | 35.9× 高速                                         |
| 型検査 (tsrs --fast + Vize Content Mapper)            | 500        | vue-tsc                | 7.70s            | 223.7ms     | 診断結果が不一致のため比較不可 (450 vs 0 件の診断) |
| Vite ビルド                                           | 1,000      | @vitejs/plugin-vue     | 1.31s            | 477.8ms     | 2.7× 高速                                          |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 115.6ms          | 109.6ms     | 1.1× 高速                                          |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 909.2ms          | 480.6ms     | 1.9× 高速                                          |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 632.1ms          | 317.3ms     | 2.0× 高速                                          |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 6.3ms            | 22.3ms      | 3.5× 低速                                          |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 3.9ms            | 2.6ms       | 1.5× 高速                                          |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.6ms            | 26.4ms      | 7.3× 低速                                          |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 1.01s            | 441.2ms     | 2.3× 高速                                          |
| Nuxt ビルド                                           | 500        | Nuxt default compiler  | 3.62s            | 3.15s       | 1.2× 高速                                          |
| Musea                                                 | 240        | —                      | n/a              | 118.5ms     | 比較不可                                           |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-ja-light.svg" alt="Vize が遅い工程も含め、計測した全工程です。各行は遅い方のツールを基準に表示しています。" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-ja-dark.svg" alt="Vize が遅い工程も含め、計測した全工程です。各行は遅い方のツールを基準に表示しています。" width="720">
</p>

**Type check: 診断結果が不一致のため比較不可.** 以下は診断数 / 終了コードです。同じエンジン内でも診断結果が異なるため、時間は観測値として残し、速度比やエンジン内順位は掲載しません。エラー注入テストの成功は同等の検査を保証しません。

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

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
| vue-tsc                            | default                          | 7.70s        | 11.92s  | 1306 MiB       | 450    |
| Vize check (1T)                    | --servers 1, RAYON_NUM_THREADS=1 | 637.8ms      | 2.96s   | 572 MiB        | 0      |
| Vize check (max)                   | auto servers                     | 507.8ms      | 4.25s   | 151 MiB        | 0      |
| Vize check (--checkers 4)          | --checkers 4                     | 462.6ms      | 5.61s   | 181 MiB        | 0      |
| Vize check (--checkers 8)          | --checkers 8                     | 457.0ms      | 5.59s   | 261 MiB        | 0      |
| Vize check (--checkers 16)         | --checkers 16                    | 456.9ms      | 5.43s   | 452 MiB        | 0      |
| Vize check (--checkers 32)         | --checkers 32                    | 499.2ms      | 5.64s   | 833 MiB        | 0      |
| tsgo + Vize mapper                 | default                          | 258.4ms      | 1.87s   | 227 MiB        | 0      |
| tsgo + Vize mapper (--checkers 4)  | --checkers 4                     | 257.6ms      | 1.69s   | 229 MiB        | 0      |
| tsgo + Vize mapper (--checkers 8)  | --checkers 8                     | 251.8ms      | 1.89s   | 231 MiB        | 0      |
| tsgo + Vize mapper (--checkers 16) | --checkers 16                    | 257.3ms      | 1.98s   | 248 MiB        | 0      |
| tsgo + Vize mapper (--checkers 32) | --checkers 32                    | 263.3ms      | 2.19s   | 272 MiB        | 0      |
| tsgo + Vue mapper                  | default                          | 2.90s        | 6.53s   | 532 MiB        | 450    |
| tsgo + Vue mapper (--checkers 4)   | --checkers 4                     | 2.87s        | 6.52s   | 538 MiB        | 450    |
| tsgo + Vue mapper (--checkers 8)   | --checkers 8                     | 2.83s        | 6.71s   | 529 MiB        | 450    |
| tsgo + Vue mapper (--checkers 16)  | --checkers 16                    | 2.79s        | 7.28s   | 532 MiB        | 450    |
| tsgo + Vue mapper (--checkers 32)  | --checkers 32                    | 2.76s        | 8.68s   | 622 MiB        | 450    |
| tsrs + Vize mapper                 | default                          | 225.3ms      | 720.0ms | 175 MiB        | 0      |
| tsrs + Vize mapper (--fast)        | --fast                           | 223.7ms      | 800.0ms | 177 MiB        | 0      |
| tsrs + Vue mapper                  | default                          | 2.79s        | 4.65s   | 529 MiB        | 450    |
| tsrs + Vue mapper (--fast)         | --fast                           | 2.70s        | 4.84s   | 533 MiB        | 450    |

tsgo: `Version 7.1.1-rc` · tsrs: `Version 7.1.1-rc (tsrs 7.1.0-rc.1, microsoft/TypeScript@752806420946)` · @vue/content-mapper: `4.0.0-alpha.8` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[パッケージの正確なバージョン](https://github.com/ubugeeei-prod/vize/tree/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6/tools/benchmarks) · [計測方法・全バリアント・生のサンプル](./architecture/performance-blacksmith.md)

## 公開 npm リリース: 移植可能なワークロード: Linux · 0.853.0

**計測日時:** 2026-12-06T14:16:52.760Z · **実行環境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較      |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | --------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 59.2ms           | 21.7ms      | 2.7× 高速 |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 291.2ms          | 153.8ms     | 1.9× 高速 |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 100.3ms          | 108.5ms     | 1.1× 低速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 847.1ms          | 434.2ms     | 2.0× 高速 |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 583.0ms          | 286.9ms     | 2.0× 高速 |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 8.5ms            | 10.0ms      | 1.2× 低速 |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 3.4ms            | 2.2ms       | 1.6× 高速 |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.6ms            | 23.4ms      | 6.4× 低速 |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 969.9ms          | 418.1ms     | 2.3× 高速 |

## 公開 npm リリース: 移植可能なワークロード: macOS · 0.853.0

**計測日時:** 2026-12-06T14:16:54.452Z · **実行環境:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較      |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | --------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 42.8ms           | 18.0ms      | 2.4× 高速 |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 216.1ms          | 170.6ms     | 1.3× 高速 |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 61.9ms           | 69.6ms      | 1.1× 低速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 612.1ms          | 411.0ms     | 1.5× 高速 |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 400.9ms          | 281.3ms     | 1.4× 高速 |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 0.7ms            | 3.9ms       | 5.8× 低速 |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 10.1ms           | 6.4ms       | 1.6× 高速 |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 9.4ms            | 50.6ms      | 5.4× 低速 |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 618.2ms          | 428.8ms     | 1.4× 高速 |

## 公開 npm リリース: 移植可能なワークロード: Windows · 0.853.0

**計測日時:** 2026-12-06T14:17:37.813Z · **実行環境:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **計測回数 / ウォームアップ回数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [ソースコミット](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [生の JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**パッケージの正確なバージョン:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm ロックファイル](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| 処理                                                  | ファイル数 | 既存ツール             | 既存ツールの時間 | Vize の時間 | 比較      |
| ----------------------------------------------------- | ---------- | ---------------------- | ---------------- | ----------- | --------- |
| SFC コンパイル                                        | 1,000      | @vue/compiler-sfc (1T) | 139.8ms          | 29.4ms      | 4.8× 高速 |
| Vite build                                            | 1,000      | @vitejs/plugin-vue     | 648.4ms          | 343.1ms     | 1.9× 高速 |
| Vite dev: サーバー起動                                | 1,000      | @vitejs/plugin-vue     | 107.1ms          | 92.1ms      | 1.2× 高速 |
| Vite dev: 初回ロード (client)                         | 1,000      | @vitejs/plugin-vue     | 1.21s            | 664.5ms     | 1.8× 高速 |
| Vite dev: 初回ロード (ssr)                            | 1,000      | @vitejs/plugin-vue     | 863.9ms          | 388.1ms     | 2.2× 高速 |
| Vite dev: コンポーネント編集の HMR フック             | 1,000      | @vitejs/plugin-vue     | 26.0ms           | 29.2ms      | 1.1× 低速 |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 1,000      | @vitejs/plugin-vue     | 5.1ms            | 2.8ms       | 1.8× 高速 |
| Vite dev: 共有型編集の HMR フック                     | 1,000      | @vitejs/plugin-vue     | 3.7ms            | 28.9ms      | 7.9× 低速 |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1,000      | @vitejs/plugin-vue     | 1.39s            | 553.4ms     | 2.5× 高速 |

## 結果の読み方

全スイートは Linux で実行します。macOS と Windows では、記載した公開 npm リリースをインストールし、移植可能なコンパイル・Vite ビルド・開発サーバーの計測のみを行います。同じ行のツール同士を比較してください。実行環境・バージョン・処理が異なる時間は直接比較できません。

開発サーバーは別々のプロセスで、空のキャッシュから起動します。変換後の SFC の import 先を要求し、Vize では ?vue&vize の URL を使います。コンポーネント編集・共有型編集・元に戻す操作のすべてで、client と SSR に最新の出力が届くことを確認してから時間を採用します。フックと出力の再配信は編集処理の別々の部分であり、ブラウザーに反映されるまでの HMR 全体の時間ではありません。

[計測方法・全バリアント・生のサンプル](./architecture/performance-blacksmith.md)
