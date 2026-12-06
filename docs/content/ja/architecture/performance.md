---
title: パフォーマンス
---

<!-- Reviewed translation; source: architecture/performance.md -->

# パフォーマンス

> **⚠️ 開発中:** Vize は現在も開発を進めており、まだ本番環境での利用に向けた準備は整っていません。ベンチマークは開発版で計測した数値であり、今後変わる可能性があります。

Vize は Rust のゼロコスト抽象化とネイティブのマルチスレッド処理を使い、標準の JavaScript 製 Vue コンパイラより高速に処理します。開発を快適に進めるうえで、処理速度は欠かせない要件です。

<!-- benchmark:environment:start -->

## ベンチマーク環境

README と全言語のページは、同じコミット済み成果物から生成します。ファイル数は各行に記載しています。

| ランナー                                 | 計測日時                 | 計測回数 | ウォームアップ |
| ---------------------------------------- | ------------------------ | -------- | -------------- |
| `blacksmith-32vcpu-ubuntu-2404` (32 CPU) | 2026-12-06T14:14:44.313Z | 5        | 1              |

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47658407031) · [6e3d8d46bf0e](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

以下のローカル環境での Linter・Formatter・実装プロファイルは過去の計測で、このスナップショットの結果ではありません。記録された環境は MacBook Pro M2 Max (12 コア、96 GB RAM)、macOS 15.3.2、Node v24.14.0、Vite v8.0.0、Vue v3.6.0-beta.10 です。

## ベンチマーク: SFC コンパイル

ファイル数: **15,000** (61,516,500 bytes).

|               | @vue/compiler-sfc | Vize    | 速度比    |
| ------------- | ----------------- | ------- | --------- |
| 1T            | 16.76s            | 3.28s   | **5.1x**  |
| workers / max | 5.71s             | 353.4ms | **16.1x** |
| 1T / max      | 16.76s            | 353.4ms | **47.4x** |

[詳しい計測方法と検証結果](./performance-blacksmith.md)

<details class="benchmark-provenance">
<summary>ツールのバージョンとバイナリのチェックサム</summary>

| ツール                   | バージョン                                                                         | バイナリ SHA-256                                                              |
| ------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Vize                     | <code>vize 0.474.0-dev</code>                                                      | <code>9417814df48badcdb49c916370027539532143f18246e7f7153f3f93c18e1955</code> |
| tsgo                     | <code>Version 7.0.2</code>                                                         | <code>4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4</code> |
| vue-tsc                  | <code>Version 6.0.3</code>                                                         | <code>8abac3bc0ab3cec75fe48dcb893d4afb0906a76447e52fceb9294309a9d35dba</code> |
| verter-tsc               | <code>verter-tsc 0.0.1-beta.7</code>                                               | <code>4b739e86911e95c30f248b9c49bbdabd8fef44a633cf56d4031c10b370bf706c</code> |
| Golar                    | <code>Golar version 0.1.11</code>                                                  | <code>a3c2ad9bd238c0d131b2f46826cdf50a819a25d2d9983bc9795f095112d535b7</code> |
| TypeScript (mapper host) | <code>Version 7.1.1-rc</code>                                                      | <code>2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd</code> |
| tsrs                     | <code>Version 7.1.1-rc (tsrs 7.1.0-rc.1, microsoft/TypeScript@752806420946)</code> | <code>9d7f26b2c80d4e45576f6e783675c5f624b055a15f94cb4089b9e9cc529722f3</code> |
| @vue/content-mapper      | <code>4.0.0-alpha.8</code>                                                         | n/a                                                                           |
| TypeScript (vue-tsc)     | <code>6.0.3</code>                                                                 | n/a                                                                           |
| Vue                      | <code>3.6.0-beta.10</code>                                                         | n/a                                                                           |
| ESLint                   | <code>v10.4.1</code>                                                               | <code>41dd060d45aca4a2144b94862e21e285bbb726b19e61db7a03c5b2e0b67973cc</code> |
| Prettier                 | <code>3.9.10</code>                                                                | <code>76c9f9e82a68d0d4329e63823ee814192de154d6f0a6440b0c7df6c30c3ee816</code> |
| Node.js                  | <code>v24.14.0</code>                                                              | n/a                                                                           |

バックエンド: ネイティブ TypeScript エンジンのパスは <code>/home/runner/&#95;work/vize/vize/node&#95;modules/@typescript/typescript-linux-x64/lib/tsc</code> です。型検査の計測では、意図的に追加した診断が検出されることを tools/benchmarks/scripts/check-gate.mjs（.github/workflows/03-check-gate.yml）で検証します。

</details>

<!-- benchmark:environment:end -->

<!-- benchmark:directory-costs:start -->

<span id="linux-directory-cost-hints"></span>

## Linux の大きなディレクトリで型 import を解決

**10,000個の兄弟ファイルがあるディレクトリで、8個の型 import を解決する型ワールドの CPU 時間が 95.9% 減少しました。** Blacksmith の独立した2ジョブで、完全な型ワールドと props 解決を比較しています。CLI 対照と密な探索の増加も下表に残しています。

計測したソース [`030807d5`](https://github.com/ubugeeei-prod/vize/commit/030807d5fbe76b6d190a598161ea50f72e2d8ce7) では、Linux の最初の4回の探索は直接答えます。5回目にディレクトリのメタデータサイズが256 KiBを超えていれば、列挙を65回目まで遅らせます。サイズは件数やファイルの存在を表さず、長い名前や削除履歴でも大きくなります。密な探索は既存の最大4,096件の索引を引き続き使い、リンク・不在・後から作られたファイルは直接探索に戻します。

`resolve_descriptor_type_world` と props 解決を毎回完了し、20ケースの完全なワールド・プロパティを版・試行間で照合しました。各サンプルは新しいワールドまたは snapshot を50個作成・破棄します。追加の兄弟数は固定フィクスチャ10個を除きます。2,000個のケースだけ名前が128 Bで、それ以外の追加ファイル名は11 Bです。

| 追加の兄弟ファイル | 型ワールド         | CPU µs: ジョブ1 |         ジョブ2 | ペアごとの変化 |
| -----------------: | ------------------ | --------------: | --------------: | -------------: |
|                 16 | eight-type-imports |   38.36 → 39.34 |   37.86 → 37.61 |    −0.7%…+1.2% |
|                 16 | inline             |     4.06 → 4.11 |     4.05 → 4.01 |    −0.9%…+1.1% |
|                 16 | one-type-import    |     7.33 → 7.43 |     7.24 → 7.15 |    −0.7%…−0.3% |
|                 16 | value-import       |     5.18 → 5.31 |     5.12 → 5.13 |    +0.7%…+1.0% |
|                256 | eight-type-imports |   79.96 → 81.24 |   78.50 → 78.48 |    −0.1%…+1.4% |
|                256 | inline             |     4.04 → 4.11 |     4.01 → 3.95 |    −0.1%…+1.2% |
|                256 | one-type-import    |     7.34 → 7.50 |     7.25 → 7.13 |    +0.1%…+2.0% |
|                256 | value-import       |     5.20 → 5.32 |     5.13 → 5.11 |    +1.9%…+2.3% |
|  2,000 / 名前128 B | eight-type-imports |  723.37 → 35.41 |  712.34 → 34.43 |         −95.1% |
|  2,000 / 名前128 B | inline             |     4.15 → 4.09 |     3.97 → 3.97 |    −1.4%…+0.3% |
|  2,000 / 名前128 B | one-type-import    |     7.67 → 7.53 |     7.29 → 7.27 |    −1.9%…−0.2% |
|  2,000 / 名前128 B | value-import       |     5.37 → 5.28 |     5.11 → 5.13 |    −0.6%…+1.7% |
|              4,096 | eight-type-imports | 794.16 → 786.10 | 745.58 → 739.53 |          −0.8% |
|              4,096 | inline             |     4.11 → 4.06 |     3.96 → 3.96 |    −0.6%…+0.1% |
|              4,096 | one-type-import    |     7.70 → 7.58 |     7.39 → 7.38 |    −1.8%…−0.1% |
|              4,096 | value-import       |     5.41 → 5.31 |     5.17 → 5.18 |    −1.0%…+0.1% |
|             10,000 | eight-type-imports |  908.09 → 37.35 |  881.19 → 35.93 |         −95.9% |
|             10,000 | inline             |     4.06 → 4.12 |     3.98 → 3.96 |    +0.2%…+3.0% |
|             10,000 | one-type-import    |     7.57 → 7.73 |     7.32 → 7.33 |    +0.2%…+2.0% |
|             10,000 | value-import       |     5.28 → 5.32 |     5.16 → 5.23 |    +1.2%…+1.3% |

小規模ディレクトリのメタデータ取得と、65回目までの直接探索には追加コストがあります。直接探索は default/request の両 snapshot で1・4・5・32・64・65・256・2,048回を測定しました。以下は2ジョブの大きい方の CPU 比で並べた、増加上位5ケースです。全100ケースと全ペアは JSON に収録しています。

| 増加の大きい直接探索                     | CPU µs: ジョブ1 |         ジョブ2 | ペアごとの変化 |
| ---------------------------------------- | --------------: | --------------: | -------------: |
| 2,000 / 名前128 B / request / 65 probes  | 707.23 → 769.32 | 686.79 → 748.22 |    +8.3%…+8.8% |
| 2,000 / 名前128 B / request / 256 probes | 757.21 → 815.69 | 740.07 → 799.19 |    +8.0%…+8.1% |
| 4,096 / default / 1 probes               |     0.67 → 0.72 |     0.66 → 0.67 |    +2.4%…+7.2% |
| 256 / request / 1 probes                 |     1.08 → 1.14 |     1.07 → 1.10 |    +2.3%…+5.5% |
| 16 / default / 5 probes                  |     7.59 → 7.92 |     7.51 → 7.84 |    +3.9%…+5.3% |

CLI は warm filesystem 上で standalone Rust バイナリの新規プロセスを起動し、同じ絶対パスの入力と全 stdout/stderr を照合しています。単一 SFC と1,000/10,000ファイルの全診断、先頭・末尾の意図的な警告まで検証します。各対照は1ウォームアップペア後の6交互ペアです。この関数の改善を CLI 全体や LSP 全体の速度には広げていません。

| CLI 対照               | ジョブ | CPU ms: 前 → 後 | 経過 ms: 前 → 後 | RSS MiB: 前 → 後 | CPU ペア比 |
| ---------------------- | -----: | --------------: | ---------------: | ---------------: | ---------: |
| flat-1000              |      1 |   40.67 → 41.67 |    40.76 → 41.77 |    34.00 → 33.75 |      +1.2% |
| flat-10000             |      1 | 383.49 → 376.72 |  384.05 → 377.18 |    82.38 → 82.25 |      −1.6% |
| single-large-directory |      1 |     2.96 → 3.33 |      3.02 → 3.38 |    26.63 → 26.75 |      +5.4% |
| flat-1000              |      2 |   40.23 → 39.99 |    40.33 → 40.08 |    34.00 → 34.00 |      −1.0% |
| flat-10000             |      2 | 375.69 → 369.66 |  376.23 → 370.15 |    82.13 → 82.13 |      −1.9% |
| single-large-directory |      2 |     3.35 → 3.31 |      3.40 → 3.37 |    26.50 → 26.50 |      −3.1% |

通常計測は Linux x64、Rust 1.100.0、最適化 ci-opt、CPU 0、Rayon 1 worker、同じ依存・入力、分離した Cargo target、profiling feature 無効です。関数はスレッド CPU、CLI は校正済み wait4 user+system CPU。3ペア×5サンプルの各中央値を使い、絶対値はペア中央値の中央値、比はペア比の中央値です。2ジョブをプールせず、図の点や範囲は信頼区間ではありません。ディレクトリセルは両版とも 80 Bで、追加キャッシュ領域はありません。

別の instrumented ジョブでは同じ型ワールド50個を処理し、getdents64 が 250回 → 0回になりました。直接探索の statx 増加も JSON に残しています。VM の PMU カウンタは既知のCPU処理による校正を通らず、cycles・instructions・cache-misses の速度主張には使っていません。トレース時間は通常計測に混ぜていません。

[通常計測と生データ](https://github.com/ubugeeei-prod/vize/actions/runs/47659393752) · [システムコール・PMU校正](https://github.com/ubugeeei-prod/vize/actions/runs/47659437996) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/linux-directory-costs.json) · [固定した計測器](https://github.com/ubugeeei-prod/vize/blob/e7ee7d90b510642c46331df4bf732c1202d93159/tools/ci/workflows/03-xray-runtime-calibration/scripts/directory-pair.py) · [PR #14537](https://github.com/ubugeeei-prod/vize/pull/14537). 通常計測 artifact は30日、トレースは90日保持。初期候補の全結果も記録しています。

[公開版 CLI の全 build・lint 対照](../guide/standalone-cli-directory-performance.md).

<!-- benchmark:directory-costs:end -->

<!-- benchmark:directory-worlds:start -->

<span id="linux-directory-probes"></span>

## Linux のディレクトリ探索

**10,000 ファイルのディレクトリから単一 SFC を lint する CPU 時間が 21.2〜22.4% 減少しました。** 同じ入力・同じ診断を返すソースビルドを Blacksmith の 2 ジョブで比較しています。1,000 ファイルのバッチは −2.7〜+1.3% と結果が分かれており、バッチ全体や LSP 全体への速度比には広げていません。

Linux の型ワールドは、最初の 4 回の探索を直接答え、必要になった時点でディレクトリ索引を作ります。少数のファイルしか使わないワールドは無関係な兄弟ファイルを列挙せずに済みます。シンボリックリンク、後から作成されたファイル、正規化パスの扱いは維持しています。

| CLI lint                  | ペアごとの CPU 変化: ジョブ 1 | ジョブ 2 |
| ------------------------- | ----------------------------: | -------: |
| CLI · 1 SFC, 10k ファイル |                        −21.2% |   −22.4% |
| CLI · 1,000 SFC           |                         −2.7% |    +1.3% |
| CLI · 10,000 SFC          |                         −1.0% |    −1.6% |

実関数は `resolve_descriptor_type_world` と props 解決を最後まで実行します。各サンプルで新しいワールドを 50 個作成・破棄し、完全なワールドとプロパティのパケットを 12 ケースで照合しました。表はジョブ別に、3 ペアそれぞれの 5 サンプルの中央値から算出しています。絶対 CPU はペア中央値の中央値、変化率はペアごとの比の中央値です。

| 追加の兄弟ファイル | 型ワールド         | CPU µs: ジョブ 1 | CPU µs: ジョブ 2 | ペアごとの CPU 変化 |
| -----------------: | ------------------ | ---------------: | ---------------: | ------------------: |
|                 16 | eight-type-imports |    36.95 → 39.08 |    36.92 → 38.73 |          +4.9…+5.5% |
|                 16 | inline             |      8.57 → 4.04 |      8.60 → 4.01 |        −53.7…−52.8% |
|                 16 | one-type-import    |     11.61 → 7.36 |     11.61 → 7.27 |        −37.8…−36.9% |
|                 16 | value-import       |      9.35 → 5.19 |      9.41 → 5.12 |        −45.6…−44.5% |
|                256 | eight-type-imports |    77.54 → 80.05 |    76.88 → 78.08 |          +1.8…+3.6% |
|                256 | inline             |     48.31 → 3.99 |     47.72 → 3.95 |        −91.7…−91.7% |
|                256 | one-type-import    |     51.59 → 7.34 |     50.95 → 7.23 |        −85.8…−85.8% |
|                256 | value-import       |     48.95 → 5.17 |     48.61 → 5.08 |        −89.6…−89.4% |
|             10,000 | eight-type-imports |  898.32 → 895.23 |  893.92 → 886.66 |          −0.8…−0.5% |
|             10,000 | inline             |    867.14 → 3.99 |    859.77 → 3.99 |        −99.5…−99.5% |
|             10,000 | one-type-import    |    868.98 → 7.30 |    863.16 → 7.30 |        −99.2…−99.2% |
|             10,000 | value-import       |    868.39 → 5.21 |    860.61 → 5.14 |        −99.4…−99.4% |

追加ファイル数には固定フィクスチャ 10 個を含みません。8 個の型 import を解決する小さなディレクトリでは CPU が 4.9〜5.5% 増え、256 個では 1.8〜3.6% 増えました。5 回目に索引を作る直接探索も、最初の 4 回分の追加コストを保持します。held snapshot の対照を含む全 36 ケースは JSON に残しています。

条件は Linux x64、glibc 2.39、AMD EPYC、Rust 1.100.0、最適化 `ci-opt`、CPU 0、Rayon 1 worker、同じ依存・入力、分離した Cargo target です。計測用 profiling feature は無効です。関数はスレッド CPU、CLI は校正済み `wait4` の user+system CPU を使います。CLI は warm filesystem 上の新規プロセスで、6 ペアに先立つ 1 ペアをウォームアップとして明示的に除外しています。全 stdout/stderr は版・試行間で一致し、バッチの全ファイル、先頭と末尾の意図的な警告を検証しています。

ジョブをまたいだプールや信頼区間ではありません。公開バイナリ同士の比較や LSP 全体の速度ではありません。JSON には全ペア、CLI の経過時間・ピーク子 RSS、ソース・実行ファイル・入力・artifact のハッシュを収録しています。

[計測実行と生データ](https://github.com/ubugeeei-prod/vize/actions/runs/47643552995) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/linux-directory-worlds.json) · [固定した計測器](https://github.com/ubugeeei-prod/vize/blob/987174b3087cc44bd651e0d31984fe7be9b7c580/tools/ci/workflows/03-xray-runtime-calibration/scripts/directory-pair.py) · [PR #14530](https://github.com/ubugeeei-prod/vize/pull/14530). Artifact は 30 日間保持。初期の警告判定で中断した実行も記録に明示しています。

<!-- benchmark:directory-worlds:end -->

## なぜ Rust なのか?

### ゼロコストの抽象化

Rust の所有権モデルにより、ガベージコレクションの一時停止が不要になります。テンプレートの AST ノードはコンパイルごとのアリーナ (`vize_carton`) に置かれ、テキストはテンプレートのソースから借用します。つまりノードは純粋なデータであり、それ自身が所有するヒープ割り当てを持ちません (`crates/vize_relief/src/relief/elements.rs`)。次の特徴があります。

- **GC による停止がない** — V8 ベースのコンパイラでは、ガベージコレクションにより予測できない急な遅延が発生する可能性があります。Vize には GC オーバーヘッドがありません。
- **JIT ウォームアップなし** — V8 の JIT コンパイラは頻繁に実行する処理を最適化するのに時間がかかります。Vize は最初の命令から全速力で実行されます。
- **予測可能なパフォーマンス** — Rust は事前にコンパイルするため、V8 による実行時の最適化判断に依存せず、実行ごとの性能が安定します。

<span id="ネイティブ-マルチスレッド"></span>

### ネイティブのマルチスレッド処理

Vize はデータ並列コンパイルに [Rayon](https://docs.rs/rayon) を使用します。各 SFC ファイルは独立してコンパイルできるため、並列処理に適しています。`crates/vize/src/commands/build/runner.rs` のバッチドライバーが入力をスレッドプールに振り分けます。

```rust
// crates/vize/src/commands/build/runner.rs — バッチドライバー
planned_inputs
    .par_iter()
    .map(|input| compile_file_with_profile(&input.source, compile_settings, &stats))
    .collect()
```

この処理ではアリーナを作成しません。`vize_atelier_sfc` 内でテンプレート、スクリプト、スタイルのコンパイルを開始する際に、ワーカーごとのプールから取得します。

```rust
// 例: crates/vize_atelier_sfc/src/compile.rs
let allocator = vize_carton::pool::acquire();
```

ワークスティーリングでは、処理を終えたスレッドが、ほかのスレッドのキューに残っている作業を引き受けます。大きなファイルと小さなファイルが混在していても、負荷を均等に分散できます。

### 効率的なメモリレイアウト

Rust の構造体レイアウトと列挙型判別子はコンパクトです。`vize_relief` の AST 表現はキャッシュに適しており、メモリ帯域幅の制約による影響を抑えます。

- **1 バイトの判別子** — `NodeType` は 27 個のバリアントを持つ `#[repr(u8)]` です (`crates/vize_relief/src/relief/core.rs`)。ノードの種別はヒープに割り当てられた文字列ではなく 1 バイトで済みます。
- **固定されたノードサイズ** — すべてのテンプレートノードにサイズの `const` アサーションが付いており、フィールドの追加で規定のサイズを超えると、ビルド時に検出できます。`ElementNode` は 104 バイト、`SimpleExpressionNode` は 88、`AttributeNode` は 56、`TextNode` は 24、`SourceLocation` は 8 です (`crates/vize_relief/src/relief/{elements,expressions,control_flow,nodes}.rs`)。
- **オブジェクトヘッダーなし** — JavaScript オブジェクト (プロトタイプチェーン、プロパティマップ、隠しクラスへのポインタを持つ) とは異なり、Rust の構造体はオーバーヘッドのない純粋なデータです。

### 実行時のオーバーヘッドなし

V8 で実行される JavaScript 製コンパイラとは異なり、Vize はネイティブコードに直接コンパイルします。JIT ウォームアップ、ガベージコレクタ、イベントループの競合はありません。CLI はプラットフォームごとに自己完結型のネイティブ実行可能ファイルとして配布されます。musl Linux ターゲットでは完全に静的リンクされており、CI がそれを検証しています (`tools/ci/commands/github/verify-musl-cli-binary.ts`)。glibc、macOS、Windows の各ターゲットでは、システムの C ライブラリに動的リンクされます。Vite プラグインは、同じコンパイラを別プロセスではなくネイティブの Node アドオン (`@vizejs/native`) として読み込みます。

<span id="パフォーマンスのためのアーキテクチャの選択"></span>

## 性能を支える設計

<span id="アリーナの割り当て"></span>

### アリーナによるメモリ割り当て

`vize_carton::Allocator` は AST ノード用のバンプアロケータであり、[`oxc_allocator`](https://docs.rs/oxc_allocator) をラップすることで、テンプレートノードと保持された JavaScript 式が 1 つのアリーナと 1 つのライフタイムを共有します (`davinci/vize_l0/src/allocator.rs`)。次の特徴があります。

- **割り当ては O(1)** — ポインタを前方に移動するだけです。フリーリストの走査や断片化の管理はありません。
- **回収も O(1) で、メモリを再利用できる** — コンパイルの終わりにアリーナは破棄されるのではなく `reset()` されます。バンプポインタはチャンクの先頭に戻り、アリーナはワーカーごとのフリーリストに返されます (`davinci/vize_l0/src/pool.rs`、ワーカーあたり最大 4 個の待機中のアリーナ)。次のファイルは OS に追加のメモリを要求せず、同じメモリを再利用します。
- **メモリの局所性が優れている** — ノードをメモリ上に連続して配置することで、ツリー走査時に L1/L2 キャッシュを効率よく利用できます。

アリーナに置かれた値は、そのコンパイル処理が終わった後も存続することはできません。この制約は Rust コンパイラが検証し (`reset` は `&mut self` を取り、プールのガードは自身のアリーナを所有します)、デバッグビルドでは世代スタンプでも検証します。アリーナの再利用後に古い値を読み出すとパニックします (`davinci/vize_l0/src/allocator/generation.rs`)。

AST には `Drop` を実装した型が 1 つもありません。アリーナのコンテナ型はドロップが必要なペイロードを拒否するため、これは慣習ではなくコンパイルエラーになります。

<span id="シングルパス-トークナイザー"></span>

### 1 回の走査で処理するトークナイザー

`vize_armature` のトークナイザーは `&[u8]` 上のバイト指向ステートマシンです (`crates/vize_armature/src/tokenizer.rs`)。トークンを実体化することは一切ありません。コンパイラのどこにも `Token` 型もトークンのベクタも存在しません。代わりに `tokenize()` が入力の末尾まで 1 回走査し、パーサーが実装する `Callbacks` の実装へイベントを送ります。各イベントは生成されたその場で同期的に処理され、トークン化と構文解析を分ける設計で必要になる中間配列を作らずに済みます。

トークナイザーからパーサーへイベントを送るプッシュ型です。パーサーが必要に応じてトークンを取り出す方式ではないため、パーサー側から走査を途中で止めることはできません。

### 文字列インターン

1 回のコンパイル内で繰り返し現れる名前 — 正規化されたディレクティブ名、アセット名、キャメルケース化された引数名 — は `vize_carton::interner` によってアリーナ上のアトムにインターンされます。コンパイル時の [`phf`](https://docs.rs/phf) セットには 181 個の既知の名前 (HTML/SVG/MathML のタグ、Vue の組み込みコンポーネント、ディレクティブ名、変換処理で特別に扱う属性) が入っており、これらはアリーナに一切触れずに `'static` リテラルへ解決されます。次の特徴があります。

- 繰り返される計算済みの名前は、1 つのアリーナ割り当てを共有します
- 既知の名前の探索はコンパイル時の完全ハッシュであり、割り当てを伴いません

インターンは一般的な経路ではなくフォールバックです。ほとんどの名前はそもそもコピーされません。タグ名、属性名、そして式の内容の多くは、テンプレートのソースから直接借用した `&'a str` スライスであり、通常の経路では何も割り当てません (フィールドごとの方針は `davinci/vize_l0/src/interner.rs` に記載されています)。

アトムは通常の `&'a str` であるため、名前の比較はポインタの同一性ではなく内容の比較です。インターンがもたらすのは割り当ての削減とキャッシュ局所性であり、`==` の高速化ではありません。

### インクリメンタルコンパイル

Vite プラグイン (`@vizejs/vite-plugin`) は、ファイル単位でメモリとディスクの 2 層にキャッシュします。プリコンパイル時には、別にファイルの変更も検出します。

- **開発と HMR 用のメモリ内キャッシュ** — 解決済みのファイルパスをキーとします (`npm/builder/vite/src/plugin/compiled-module-cache.ts`)。ホットアップデート時に該当するエントリを明示的に破棄するため、変更されたファイルだけが再コンパイルされ、その隣接ファイルは再コンパイルされません。
- **プリコンパイルの変更検出** — `mtime` とサイズをキーとし、比較は Rust 側で行われます (`crates/vize_atelier_sfc/src/vite_plugin/precompile.rs`)。バッチが再コンパイルするファイルを決めるのはこのゲートです。
- **プロセスをまたいで使うディスクキャッシュ** — `node_modules/.vize/vite-precompile` に置かれ、ソースの SHA-256 ハッシュに加えて、コンパイラのバイナリの同一性と解決済みオプションを含むマニフェストキーを使います (`npm/builder/vite/src/plugin/precompile-cache-key.ts`)。ここで内容ハッシュを使うのは、`mtime` がマシンやチェックアウトをまたいで信頼できないからです。

<span id="実測-アリーナと式の作業"></span>

## 実測: アリーナと式の処理

上記のコンパイラ内部の処理は、クレートごとのマイクロベンチマーク (`cargo bench --bench davinci`) によって、規模や構造の異なる 6 つの固定フィクスチャ `tools/benchmarks/crates/davinci_harness/fixtures/{small,medium,large,stress-deep,stress-wide,stress-interp}.vue` 上で測定されます。

**これらの数値の読み方。** 割り当て回数は決定論的でマシンに依存しないため、同じ条件で正確に比較でき、回帰の検出に使います。実行時間は共有の開発マシン上で `--quick` サンプリングにより測定されたもので、**方向性を示すだけ**です。基準とするランナー (Blacksmith) での実行時間の記録はまだありません。`docs/davinci/plan/budgets.toml` の `wall_p50_ns` と `allocs` は別々に読みます。`0` は、実行時間では基準値が未記録であることを、割り当て回数では実測で割り当てがなかったことを示します。割り当て回数の基準値は既に記録されており、実行時間の基準値の有無にかかわらず、回帰の検出に使います。実行ごとの結果ファイルは `tools/benchmarks/results/davinci/` に出力されますが、これはローカルの成果物であり、コミットされたベースラインではありません。

文字列とアリーナの処理を変更する前後で、コンパイル 1 回あたりのメモリ割り当て回数を比較しました。同じフィクスチャによる正確な回数です。

| フィクスチャ    | パース    | DOM コンパイル | SSR コンパイル | Vapor コンパイル |
| --------------- | --------- | -------------- | -------------- | ---------------- |
| `small`         | 21 → 9    | 52 → 39        | 73 → 60        | 90 → 73          |
| `medium`        | 171 → 107 | 329 → 264      | 1,099 → 1,030  | 588 → 515        |
| `large`         | 350 → 272 | 656 → 573      | 1,106 → 983    | 1,136 → 1,003    |
| `stress-deep`   | 397 → 155 | 669 → 426      | 612 → 369      | 764 → 514        |
| `stress-wide`   | 213 → 204 | 255 → 245      | 416 → 405      | 280 → 261        |
| `stress-interp` | 616 → 105 | 1,048 → 536    | 3,149 → 2,637  | 1,495 → 974      |

ノードのサイズもそれに伴って縮小し、新しいサイズは `const` アサーションで固定されています。`RootNode` 296 → 224 バイト、`DirectiveNode` 208 → 176、`ElementNode` 128 → 104、`SimpleExpressionNode` 120 → 88、`AttributeNode` 80 → 56、`TextNode` 32 → 24。

**ピーク常駐メモリ。** 最も大きな効果があったのは、ファイルをまたいだアリーナの再利用です。ここで示すのは、速度ではなくメモリ使用量の改善です。コミット済みコーパスの 36,541 個の SFC すべてをコンパイルした場合 (`vize build "tests/_fixtures/_git/**/*.vue" --format stats`、`ci-opt` バイナリ、`/usr/bin/time -l` の最大常駐セットサイズ、前後で同一マシン):

| ワーカー数 | 変更前   | 変更後   | 変化       | 各実行回数 |
| ---------- | -------- | -------- | ---------- | ---------- |
| 12         | 766.5 MB | 171.1 MB | **−77.7%** | 5          |
| 1          | 717.0 MB | 88.2 MB  | **−87.7%** | 3          |

ワーカーが 1 個の場合はスケジューリングの影響を受けません。この条件でのメモリ使用量の減少から、以前はワーカー単位のアリーナではなく、ファイルを処理するたびにメモリが蓄積していたことが分かります。実行時間はノイズの範囲内で変化なく、出力された 36,541 ファイルはすべてバイト単位で同一でした (SHA-256 マニフェストを比較)。

**式の再パース。** テンプレートの式はテンプレート解析時に一度だけ解析され、ノードに保持されるようになりました。後続の処理は、テキストを再解析せず、保持された AST を読みます。SSR の処理では `stress-interp` フィクスチャのコンパイル 1 回あたりの冗長な式の再解析が 500 回からゼロになり、解析と後続処理を合わせた実行時間は、AST を保持する変更を加える前と比べて **−13.6%** となりました (346.8µs → 299.8µs)。解析のコストは増えましたが、後続処理のコストはそれ以上に減っています。DOM と Vapor の処理にはそのフィクスチャで削除できる再解析がなかったため、増えた解析コストを依然として負担しています。この追加コストの解消は今後の課題であり、達成済みの改善には含めていません。

## ベンチマーク: Linter — Patina vs eslint-plugin-vue

**15,000 個の Vue SFC ファイル**のリンティング (ローカルワークステーション):

|          | eslint-plugin-vue (ST) | Vize Patina (ST) | 速度比    | eslint-plugin-vue (MT) | Vize Patina (MT) | 速度比    | **eslint ST 対 Vize MT** |
| -------- | ---------------------- | ---------------- | --------- | ---------------------- | ---------------- | --------- | ------------------------ |
| **時間** | 45.08秒                | 4.02秒           | **11.2x** | 16.38秒                | 784ミリ秒        | **20.9x** | **57.5x**                |

再現するには、`vp run --workspace-root bench:lint` を実行します。

<span id="タイプ認識型-lint-プロファイル"></span>

### 型情報を使う lint のプロファイル

型情報を使う lint では、SFC の解析、Croquis による解析、仮想 TypeScript の生成、テンプレート内の問い合わせ対象の収集、Corsa への問い合わせといった処理に時間がかかります。テンプレートの型情報を使うルールが複数有効な場合、Patina は AST を 1 回走査してテンプレート式と Promise の問い合わせ対象をまとめて収集し、その後 Corsa に問い合わせます。安全でないテンプレート式と、処理されていない Promise の検査では、OXC による式の解析結果も共有します。両方のルールを有効にしても、同じテンプレート式を重複して解析しません。

`vize lint --profile --preset opinionated src` を実行すると、手元のプロジェクトで各処理の所要時間を確認できます。プロファイルの冒頭には、計測対象が全体の経過時間をどれだけカバーしているか、各ワーカーの累積時間、低速判定のしきい値を超えた回数、内部処理の計測範囲を確認するための項目があります。続くファイル別の結果には、各処理の時間の割合とスループットを表示します。操作別の結果には、時間のかかる内部処理や、最大時間と平均時間の偏りを表示します。

<span id="ベンチマーク-フォーマッタ-グリフと-prettier"></span>

## ベンチマーク: フォーマッタ — Glyph と Prettier

**15,000 個の Vue SFC ファイル**のフォーマット (ローカルワークステーション):

|          | Prettier (CLI) | Vize Glyph (ST) | 速度比    | Vize Glyph (MT) | **Prettier CLI と Vize MT** |
| -------- | -------------- | --------------- | --------- | --------------- | --------------------------- |
| **時間** | 101.20秒       | 2.97秒          | **34.1x** | 835ミリ秒       | **121.2x**                  |

再現するには、`vp run --workspace-root bench:fmt` を実行します。

<!-- benchmark:typecheck:start -->

## ベンチマーク: 型検査

README と全言語のページは、同じコミット済み成果物から生成します。ファイル数は各行に記載しています。

| ランナー                                 | 計測日時                 | 計測回数 | ウォームアップ |
| ---------------------------------------- | ------------------------ | -------- | -------------- |
| `blacksmith-32vcpu-ubuntu-2404` (32 CPU) | 2026-12-06T14:14:44.313Z | 5        | 1              |

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47658407031) · [6e3d8d46bf0e](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

| 対象            | ファイル数 | 比較ツール | 比較ツールの中央値 | Vize 1T | Vize max | 速度比                                             |
| --------------- | ---------- | ---------- | ------------------ | ------- | -------- | -------------------------------------------------- |
| 型検査          | 500        | vue-tsc    | 7.70s              | 637.8ms | 507.8ms  | 診断結果が不一致のため比較不可 (450 vs 0 件の診断) |
| 巨大 SFC 型検査 | 1          | vue-tsc    | 2.90s              | 430.1ms | 435.3ms  | **6.7x**                                           |

**Type check: 診断結果が不一致のため比較不可.** 以下は診断数 / 終了コードです。同じエンジン内でも診断結果が異なるため、時間は観測値として残し、速度比やエンジン内順位は掲載しません。エラー注入テストの成功は同等の検査を保証しません。

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

型検査の速度比は、Vue プロジェクトが実際に使っている型チェッカー vue-tsc との比較です。vue-tsc は JavaScript 版 TypeScript コンパイラを、Vize はネイティブ tsgo を動かすため、この倍率にはツールチェーン全体の差が含まれ、Vue レイヤ単体の差ではありません。Vue レイヤだけを見たい場合は、詳細スナップショットのエンジンクラス別の表で同一エンジン同士の順位を比較してください。各計測で診断処理の検証を通過していますが、ツール間で診断の対応範囲は異なります。精度の同等性や、過去の Vize からの性能改善を示す倍率ではありません。検証を通過しなかった比較ツールには、時間や順位を掲載しません。

[詳しい計測方法と検証結果](./performance-blacksmith.md)

以下のプロファイルは過去のローカル計測であり、今回の比較には含まれません。

<!-- benchmark:typecheck:end -->

<span id="タイプチェッカープロファイル"></span>

### 型チェッカーのプロファイル

500 個の SFC を使うフィクスチャでは、処理時間の大半を Corsa CLI コマンドが占めます。一方、import の書き換えを省略できるファイルでは、従来必要だった OXC の解析が不要になりました。これは、Vue のモジュール指定子を含まないファイルに適用される高速化です。

| メトリック                 | 前          | 現在        |
| -------------------------- | ----------- | ----------- |
| `canon.import.rewrite.vue` | 26.77ミリ秒 | 2.45ミリ秒  |
| 生成された最大の仮想 TS    | 15,401B     | 14,414B     |
| プロファイルの合計経過時間 | 1.88秒      | 668ミリ秒   |
| Corsa 診断フェーズ         | 1.67秒      | 482ミリ秒   |
| Corsa CLI 解析             | 該当なし    | 10.41ミリ秒 |

Rust 側の `virtual project` フェーズでは、ファイルごとに SFC の解析、Croquis による解析、仮想 TS の生成、import の書き換えを行います。`VirtualProject::register_paths` がこれらの処理を rayon のスレッドプールに振り分けます。ワークスペースのオプションを解決した後は、各 `.vue` ファイルを独立して処理できるため、バッチ内で並列に実行できます。1,000 個の SFC を使うフィクスチャでは、Corsa を呼び出す前のこの処理が約 71 ms から約 25 ms に短縮されました。

<span id="診断を多用する-e2e-フィクスチャ"></span>

### 診断が多いアプリケーションでの E2E 計測

`tools/benchmarks/scripts/check.ts` は、フィクスチャが存在する場合、`tests/_fixtures/_git/npmx.dev` アプリも測定します。実際のアプリケーションを使い、診断を元のソースへ対応付ける処理も計測します。

| フィクスチャ    | ソース SFC ファイル | 仮想ファイル | 診断  | Vize Canon |
| --------------- | ------------------- | ------------ | ----- | ---------- |
| npmx.dev アプリ | 134                 | 226          | 1,053 | 1.94秒     |

このフィクスチャでは、CLI の診断結果を解析する時間は約 7 ミリ秒で、処理時間の大半は Corsa CLI コマンドが占めます。フレームワークの自動インポート用スタブを 1 つのアンビエント宣言ファイルにまとめたことで、生成される仮想 TS ファイルの最大サイズも約 275 KB から 144 KB に減りました。

<!-- benchmark:vite:start -->

## ベンチマーク: Vite プラグイン

README と全言語のページは、同じコミット済み成果物から生成します。ファイル数は各行に記載しています。

| ランナー                                 | 計測日時                 | 計測回数 | ウォームアップ |
| ---------------------------------------- | ------------------------ | -------- | -------------- |
| `blacksmith-32vcpu-ubuntu-2404` (32 CPU) | 2026-12-06T14:14:44.313Z | 5        | 1              |

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47658407031) · [6e3d8d46bf0e](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

ファイル数: **1,000**.

|                                                       | @vitejs/plugin-vue | @vizejs/vite-plugin | 速度比   |
| ----------------------------------------------------- | ------------------ | ------------------- | -------- |
| Vite ビルド                                           | 1.31s              | 477.8ms             | **2.7x** |
| Vite dev: サーバー起動                                | 115.6ms            | 109.6ms             | 1.1x     |
| Vite dev: 初回ロード (client)                         | 909.2ms            | 480.6ms             | 1.9x     |
| Vite dev: 初回ロード (ssr)                            | 632.1ms            | 317.3ms             | 2.0x     |
| Vite dev: コンポーネント編集の HMR フック             | 6.3ms              | 22.3ms              | 0.28x    |
| Vite dev: コンポーネント編集後の再配信 (client + ssr) | 3.9ms              | 2.6ms               | 1.5x     |
| Vite dev: 共有型編集の HMR フック                     | 3.6ms              | 26.4ms              | 0.14x    |
| Vite dev: 共有型編集後の再配信 (client + ssr)         | 1.01s              | 441.2ms             | 2.3x     |

[詳しい計測方法と検証結果](./performance-blacksmith.md)

<!-- benchmark:vite:end -->

それまでここに掲載していた `957ms` / `479ms` / `2.0x` は、#3392 以前の `tools/benchmarks/scripts/vite.ts` によるものでした。このハーネスは、ウォームアップが残した永続プリコンパイルキャッシュ付きの Vize と、ゼロからコンパイルする `@vitejs/plugin-vue` を比較していました。現在このハーネスは実行マシン上でコールドとウォームを別々に報告するため、その出力はローカルな診断値であり、公開できる速度比ではありません。`vp run --workspace-root bench:vite` は変更前後の自己比較に使ってください。

<!-- benchmark:directory-layouts:start -->
<span id="linux-directory-layouts"></span>

## Linux ディレクトリの物理配置

同じ追加ファイル4,000個のコーパスでも、Blacksmith の別ジョブではディレクトリのメタデータサイズが124・128・132 KiBに分かれました。サイズのヒントが適用される配置と、変化しなかった配置をすべて残しています。

以下はマージ済みソース [`b08b19cd`](https://github.com/ubugeeei-prod/vize/commit/b08b19cd69e641605cdd50fd4c781eb31b5b7bdf) と基準 [`1c58dd0f`](https://github.com/ubugeeei-prod/vize/commit/1c58dd0f0286738f45187a2b564ccdb78dda3044) の比較です。Linux はメタデータサイズが128 KiB以上なら列挙を65回目まで遅らせます。128 KiBの配置では型 import 8個の処理が約95%改善し、124 KiBの配置はほぼ横ばいでした。サイズはファイルの存在を判定する根拠には使いません。

| 追加ファイル | ジョブ | メタデータ KiB | 型ワールド CPU µs: 前 → 後 | CPU 変化 |
| --- | ---: | ---: | ---: | ---: |
| 16 | 1 | 4 | 38.60 → 38.49 | −0.3% |
| 16 | 2 | 4 | 38.77 → 38.65 | −0.3% |
| 256 | 1 | 12 | 80.88 → 80.71 | −0.8% |
| 256 | 2 | 12 | 80.06 → 80.22 | +0.4% |
| 2,000 / 128 B | 1 | 404 | 35.64 → 35.54 | −0.8% |
| 2,000 / 128 B | 2 | 392 | 35.02 → 34.95 | −0.1% |
| 4,000 | 1 | 124 | 776.83 → 774.03 | −0.5% |
| 4,000 | 2 | 124 | 753.30 → 755.69 | −0.5% |
| 4,096 | 1 | 124 | 796.56 → 786.77 | −1.2% |
| 4,096 | 2 | 128 | 763.58 → 36.10 | −95.3% |
| 10,000 | 1 | 268 | 36.77 → 36.80 | +0.1% |
| 10,000 | 2 | 288 | 36.34 → 36.17 | −0.4% |

追加数は型モジュール8個と SFC 2個を除き、2,000個のケースだけ名前が128 Bです。絶対値とペア比の中央値は、それぞれ計算するため単純な割り算とは異なる場合があります。

### 採用前後の全キャンペーン

| Campaign | Job | Padding | Metadata KiB | World CPU change |
| --- | ---: | ---: | ---: | ---: |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721) | 1 | 4,000 | 132 | −95.0% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721) | 1 | 4,096 | 132 | −95.2% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721) | 2 | 4,000 | 128 | −0.8% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721) | 2 | 4,096 | 128 | −1.3% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) | 1 | 4,000 | 132 | −95.1% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) | 1 | 4,096 | 132 | −95.2% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) | 2 | 4,000 | 128 | −95.1% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) | 2 | 4,096 | 128 | −95.1% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629) | 1 | 4,000 | 124 | −0.5% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629) | 1 | 4,096 | 124 | −1.2% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629) | 2 | 4,000 | 124 | −0.5% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629) | 2 | 4,096 | 128 | −95.3% |

最初の strict-prototype は128 KiBを超える比較だったため、境界ちょうどの配置で適用されませんでした。比較を128 KiB以上に修正しています。inclusive-candidate の4,000追加・held snapshot・65回探索では CPU が +6.9%…+9.5% 増えました。マージ後の124 KiB配置では同じ索引猶予が適用されません。全120ケースとすべてのペアを JSON に保持しています。

### 通常 CLI の全対照

| Case | CPU change | Wall change | Peak child RSS change |
| --- | ---: | ---: | ---: |
| eight-type-imports-10000 | −4.5%…−3.7% | −4.6%…−3.8% | +0.5% |
| eight-type-imports-16 | −0.6%…+0.6% | −0.5%…+0.4% | −0.5% |
| eight-type-imports-2000 | +0.8%…+3.4% | +0.9%…+3.5% | 0.0% |
| eight-type-imports-256 | −2.2%…+1.3% | −2.3%…+1.2% | 0.0%…+0.5% |
| eight-type-imports-4000 | +0.2%…+1.7% | +0.2%…+1.8% | −0.9%…0.0% |
| eight-type-imports-4096 | −18.9%…−1.7% | −18.7%…−1.7% | −0.9%…−0.5% |
| flat-1000 | −0.5%…−0.2% | −0.5%…−0.2% | +0.4% |
| flat-10000 | −1.7%…0.0% | −1.7%…0.0% | −0.3%…0.0% |
| single-large-directory | −1.7%…+1.1% | −1.7%…+1.1% | −0.9%…+0.5% |
| eight-type-imports-build-10000 | −8.8%…+0.3% | −8.9%…+0.3% | −0.6%…0.0% |
| eight-type-imports-build-16 | −0.8%…+2.8% | −0.9%…+3.0% | −1.2%…−0.6% |
| eight-type-imports-build-2000 | −0.4%…+0.4% | −0.4%…+0.3% | 0.0%…+0.6% |
| eight-type-imports-build-256 | −3.7%…+0.9% | −3.6%…+0.9% | −1.3%…0.0% |
| eight-type-imports-build-4000 | −0.6%…+2.8% | −0.6%…+3.2% | −0.6%…0.0% |
| eight-type-imports-build-4096 | −0.2%…+5.1% | −0.2%…+5.1% | +0.6% |

マージ済みソースの2ジョブは、通常360観測と明示的な60ウォームアップを保持します。9 lint ケースの全診断が一致し、6 build ケースは8個の runtime props と生成 JS 全体のバイト一致を確認しました。build の生 stderr も保持し、比較では ANSI 色と既知の最終成功サマリーの時間だけを除きます。

### libc と命令モデルの別観測

| Padding | Callgrind guest instructions: base → candidate |
| --- | ---: |
| 256 | 38,669,393 → 38,680,930 |
| 4,000 | 227,996,529 → 24,844,934 |
| 4,096 | 231,766,852 → 24,817,082 |

別の50ワールド観測では、4,000/4,096追加の getdents64 が250回から0回になりました。Callgrind は Rust・libc・起動処理を含むコマンド全体の命令・分岐モデルです。計測ソースはレビュー済み候補で、マージ後と Rust ソース・依存は同一です。PMU は既知の busy/sleep 対照の両方で37 instructions・0 cyclesとなり、校正に通りませんでした。モデルやトレース時間を実時間・物理ハードウェアの速度比に使っていません。

通常計測は Linux x64・Rust 1.100.0・ci-opt・CPU 0・Rayon 1、同一依存と入力、分離した Cargo target、profiling feature 無効です。関数はスレッド CPU、CLI は校正済み wait4 user+system と子プロセスのピーク RSSです。ファイルシステムは warm で、CLI は毎回新規プロセス。ジョブをプールせず、表の範囲は信頼区間ではありません。アプリ全体・LSP・mapper throughput の改善率は示していません。

[Merged-source run and raw observations](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629) · [Separate trace and models](https://github.com/ubugeeei-prod/vize/actions/runs/47674357924) · [All campaigns and paired results](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/linux-directory-layouts.json)
<!-- benchmark:directory-layouts:end -->
