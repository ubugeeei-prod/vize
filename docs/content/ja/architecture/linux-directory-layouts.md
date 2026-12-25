---
title: Linux ディレクトリの物理配置
---

<span id="linux-directory-layouts"></span>

# Linux ディレクトリの物理配置

同じ追加ファイル4,000個のコーパスでも、Blacksmith の別ジョブではディレクトリのメタデータサイズが124・128・132 KiBに分かれました。サイズのヒントが適用される配置と、変化しなかった配置をすべて残しています。

以下はマージ済みソース [`b08b19cd`](https://github.com/ubugeeei-prod/vize/commit/b08b19cd69e641605cdd50fd4c781eb31b5b7bdf) と基準 [`1c58dd0f`](https://github.com/ubugeeei-prod/vize/commit/1c58dd0f0286738f45187a2b564ccdb78dda3044) の比較です。Linux はメタデータサイズが128 KiB以上なら列挙を65回目まで遅らせます。128 KiBの配置では型 import 8個の処理が約95%改善し、124 KiBの配置はほぼ横ばいでした。サイズはファイルの存在を判定する根拠には使いません。

| 追加ファイル  | ジョブ | メタデータ KiB | 型ワールド CPU µs: 前 → 後 | CPU 変化 |
| ------------- | -----: | -------------: | -------------------------: | -------: |
| 16            |      1 |              4 |              38.60 → 38.49 |    −0.3% |
| 16            |      2 |              4 |              38.77 → 38.65 |    −0.3% |
| 256           |      1 |             12 |              80.88 → 80.71 |    −0.8% |
| 256           |      2 |             12 |              80.06 → 80.22 |    +0.4% |
| 2,000 / 128 B |      1 |            404 |              35.64 → 35.54 |    −0.8% |
| 2,000 / 128 B |      2 |            392 |              35.02 → 34.95 |    −0.1% |
| 4,000         |      1 |            124 |            776.83 → 774.03 |    −0.5% |
| 4,000         |      2 |            124 |            753.30 → 755.69 |    −0.5% |
| 4,096         |      1 |            124 |            796.56 → 786.77 |    −1.2% |
| 4,096         |      2 |            128 |             763.58 → 36.10 |   −95.3% |
| 10,000        |      1 |            268 |              36.77 → 36.80 |    +0.1% |
| 10,000        |      2 |            288 |              36.34 → 36.17 |    −0.4% |

追加数は型モジュール8個と SFC 2個を除き、2,000個のケースだけ名前が128 Bです。絶対値とペア比の中央値は、それぞれ計算するため単純な割り算とは異なる場合があります。

### 採用前後の全キャンペーン

| Campaign                                                                              | Job | Padding | Metadata KiB | World CPU change |
| ------------------------------------------------------------------------------------- | --: | ------: | -----------: | ---------------: |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721)    |   1 |   4,000 |          132 |           −95.0% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721)    |   1 |   4,096 |          132 |           −95.2% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721)    |   2 |   4,000 |          128 |            −0.8% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721)    |   2 |   4,096 |          128 |            −1.3% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) |   1 |   4,000 |          132 |           −95.1% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) |   1 |   4,096 |          132 |           −95.2% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) |   2 |   4,000 |          128 |           −95.1% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) |   2 |   4,096 |          128 |           −95.1% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629)       |   1 |   4,000 |          124 |            −0.5% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629)       |   1 |   4,096 |          124 |            −1.2% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629)       |   2 |   4,000 |          124 |            −0.5% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629)       |   2 |   4,096 |          128 |           −95.3% |

最初の strict-prototype は128 KiBを超える比較だったため、境界ちょうどの配置で適用されませんでした。比較を128 KiB以上に修正しています。inclusive-candidate の4,000追加・held snapshot・65回探索では CPU が +6.9%…+9.5% 増えました。マージ後の124 KiB配置では同じ索引猶予が適用されません。全120ケースとすべてのペアを JSON に保持しています。

### 通常 CLI の全対照

| Case                           |   CPU change |  Wall change | Peak child RSS change |
| ------------------------------ | -----------: | -----------: | --------------------: |
| eight-type-imports-10000       |  −4.5%…−3.7% |  −4.6%…−3.8% |                 +0.5% |
| eight-type-imports-16          |  −0.6%…+0.6% |  −0.5%…+0.4% |                 −0.5% |
| eight-type-imports-2000        |  +0.8%…+3.4% |  +0.9%…+3.5% |                  0.0% |
| eight-type-imports-256         |  −2.2%…+1.3% |  −2.3%…+1.2% |            0.0%…+0.5% |
| eight-type-imports-4000        |  +0.2%…+1.7% |  +0.2%…+1.8% |            −0.9%…0.0% |
| eight-type-imports-4096        | −18.9%…−1.7% | −18.7%…−1.7% |           −0.9%…−0.5% |
| flat-1000                      |  −0.5%…−0.2% |  −0.5%…−0.2% |                 +0.4% |
| flat-10000                     |   −1.7%…0.0% |   −1.7%…0.0% |            −0.3%…0.0% |
| single-large-directory         |  −1.7%…+1.1% |  −1.7%…+1.1% |           −0.9%…+0.5% |
| eight-type-imports-build-10000 |  −8.8%…+0.3% |  −8.9%…+0.3% |            −0.6%…0.0% |
| eight-type-imports-build-16    |  −0.8%…+2.8% |  −0.9%…+3.0% |           −1.2%…−0.6% |
| eight-type-imports-build-2000  |  −0.4%…+0.4% |  −0.4%…+0.3% |            0.0%…+0.6% |
| eight-type-imports-build-256   |  −3.7%…+0.9% |  −3.6%…+0.9% |            −1.3%…0.0% |
| eight-type-imports-build-4000  |  −0.6%…+2.8% |  −0.6%…+3.2% |            −0.6%…0.0% |
| eight-type-imports-build-4096  |  −0.2%…+5.1% |  −0.2%…+5.1% |                 +0.6% |

マージ済みソースの2ジョブは、通常360観測と明示的な60ウォームアップを保持します。9 lint ケースの全診断が一致し、6 build ケースは8個の runtime props と生成 JS 全体のバイト一致を確認しました。build の生 stderr も保持し、比較では ANSI 色と既知の最終成功サマリーの時間だけを除きます。

### libc と命令モデルの別観測

| Padding | Callgrind guest instructions: base → candidate |
| ------- | ---------------------------------------------: |
| 256     |                        38,669,393 → 38,680,930 |
| 4,000   |                       227,996,529 → 24,844,934 |
| 4,096   |                       231,766,852 → 24,817,082 |

別の50ワールド観測では、4,000/4,096追加の getdents64 が250回から0回になりました。Callgrind は Rust・libc・起動処理を含むコマンド全体の命令・分岐モデルです。計測ソースはレビュー済み候補で、マージ後と Rust ソース・依存は同一です。PMU は既知の busy/sleep 対照の両方で37 instructions・0 cyclesとなり、校正に通りませんでした。モデルやトレース時間を実時間・物理ハードウェアの速度比に使っていません。

通常計測は Linux x64・Rust 1.100.0・ci-opt・CPU 0・Rayon 1、同一依存と入力、分離した Cargo target、profiling feature 無効です。関数はスレッド CPU、CLI は校正済み wait4 user+system と子プロセスのピーク RSSです。ファイルシステムは warm で、CLI は毎回新規プロセス。ジョブをプールせず、表の範囲は信頼区間ではありません。アプリ全体・LSP・mapper throughput の改善率は示していません。

[Merged-source run and raw observations](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629) · [Separate trace and models](https://github.com/ubugeeei-prod/vize/actions/runs/47674357924) · [All campaigns and paired results](https://github.com/ubugeeei-prod/vize/blob/main/.x/benchmarks/results/linux-directory-layouts.json)
