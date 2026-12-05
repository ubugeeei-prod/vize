---
title: 単独 CLI のパフォーマンス
---

<!-- Reviewed translation; source: guide/standalone-cli-performance.md; scope: complete measurement report and limitations -->

# 単独 CLI のパフォーマンス

**Vize 0.846.0 の単独 Rust CLI は、scoped CSS を含む単一ファイルのビルド 7 ケースで、0.845.0 より CPU 時間を 17.5〜31.4% 削減しました。** Blacksmith 上で公開 tar.gz 内の Linux GNU `vize` 実行ファイルを直接起動し、コンパイル結果の完全一致を確認しています。ビルド各ケースの子プロセスのピーク RSS は 3.7〜12.0% 減少しました。

毎回プロセスを起動し直し、1 つの SFC をコンパイルしてディスクへ出力します。ファイルシステムが温まった状態で、CPU 1 個、`--threads 1` に固定した短い `vize build` の測定です。Vite/Nuxt アプリ全体のビルドや、起動済みコンパイラーの処理時間を測った結果ではありません。

<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/public-cli-scoped-css-ja-mobile.svg"><img src="/benchmarks/public-cli-scoped-css-ja.svg" alt="scoped CSS のビルド 7 ケースと lint・format 対照ケースの CPU 比。独立した Blacksmith 3 実行で測定。lint は微増しています。各範囲は下表に掲載しています。" style="width:100%;height:auto"></picture>

各点は、独立した 1 実行で旧版・新版を交互に測った 9 ペアの比率の中央値です。範囲は 3 実行の中央値の最小〜最大を表し、信頼区間ではありません。異なる実行のサンプルは混ぜていません。

<!-- benchmark:public-cli:start -->

| ケース                   | CPU 時間の変化 | 経過時間の変化 | 子プロセスのピーク RSS の変化 |
| ------------------------ | -------------: | -------------: | ----------------------------: |
| 通常の scoped CSS        |   −29.5…−25.0% |   −29.7…−24.4% |                    −9.8…−9.6% |
| Unicode セレクター       |   −29.3…−27.0% |   −28.6…−26.8% |                   −10.7…−9.6% |
| @media                   |   −31.4…−27.8% |   −30.6…−24.7% |                   −10.8…−9.8% |
| @keyframes               |   −20.2…−17.5% |   −18.9…−12.5% |                    −6.0…−4.8% |
| ベンダー付き keyframes   |   −20.4…−19.8% |   −20.6…−19.3% |                    −6.0…−3.7% |
| 文字列・コメント内の記号 |   −29.2…−28.1% |   −30.2…−27.8% |                  −11.9…−10.6% |
| 128 セレクター           |   −29.8…−26.8% |   −29.3…−24.4% |                   −12.0…−8.5% |
| Lint · 対照              |     +1.1…+2.5% |     +1.2…+2.8% |                    +2.3…+3.4% |
| Format · 対照            |     −1.3…−0.3% |     −2.1…−0.6% |                          0.0% |

<!-- benchmark:public-cli:end -->

負の値は使用量の減少を表します。変更していない lint 対照は微増し、format の変化は小さいため、これらも結果に含めています。測定したビルド経路の改善であり、ツールチェーン全体の高速化という主張ではありません。

## 変更内容と適用範囲

scoped CSS のバイト位置を保持したマスクは ASCII なので、keyframes のパターンで Unicode 処理を初期化しないようにしました。関連する記号がない場合は keyframes 処理を省略し、animation の検索は keyframe 名が見つかるまで遅延します。コメント・文字列・Unicode セレクター・ベンダー付きキーワードの出力は一致しています。

効果はプロセスの寿命によって変わります。別途行った起動済みプロセス内のマイクロベンチマークでは、実際の keyframes を含むケースに小さな増加がありました。また、3,000 SFC のプロセス内比較ではコンパイラー全体の高速化は確認できていません。[最適化 PR の測定結果とトレードオフ](https://github.com/ubugeeei-prod/vize/pull/14505)も参照してください。このページは、CLI を毎回起動するときに支払う初期化処理を含む測定です。

## 測定条件と検証

- `blacksmith-32vcpu-ubuntu-2404` 上で 3 回測定し、CPU 0 に固定。トレースを付けず、公開済みの Linux x64 GNU バイナリをそのまま実行しました。
- ビルド 7 ケースと対照 2 ケースで通常測定 486 回、ウォームアップ 54 回、同じジョブでの測定器検証 51 回。各実行の前に入力を復元しています。
- CPU は `wait4` の子プロセスの user+system 時間をマイクロ秒単位で取得。経過時間は fork/exec/wait を含む `CLOCK_MONOTONIC_RAW`、RSS は子プロセスのピーク値です。同時刻のプロセスツリー全体の RSS やハードウェアカウンターの値ではありません。
- 測定器は実際に CPU を 20 ms 使用する処理と 20 ms の sleep を区別し、触れたメモリ、終了コード、シグナル、証跡ファイルの上書き拒否を先に検証しました。
- コンパイル済み JavaScript の全バイト、順序を含む lint 診断の全項目、整形済み Vue ファイルは旧版・新版で一致しています。公開アーカイブ、実行した ELF、測定ドライバー、全観測ファイルのハッシュを保存しています。

規模感として、最初の実行の通常 SFC では CPU 中央値が 2.982 ms から 2.335 ms になりました。表の比率は 9 ペアの比率の中央値なので、この 2 つの中央値を割った値とは異なる場合があります。短い単独コマンドの結果をアプリ全体のビルド時間へ拡張することはできません。

## 証跡と再現方法

[実行 1](https://github.com/ubugeeei-prod/vize/actions/runs/47562219015)、[実行 2](https://github.com/ubugeeei-prod/vize/actions/runs/47562552261)、[実行 3](https://github.com/ubugeeei-prod/vize/actions/runs/47562687702) に、生の観測データと実行した両バイナリを保存しています。Artifact の保持期間は 90 日です。

[リポジトリ内の測定記録](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/public-cli-scoped-css-0.846.0.json)には、81 個のケース・指標・実行別の比率、ソースリビジョン、ELF ハッシュ、完全な Artifact の SHA-256 を収録しています。[固定リビジョンのドライバー](https://github.com/ubugeeei-prod/vize/blob/08c6f418db486c68bd44927aa4983967ec87cf13/tools/benchmarks/scripts/public-cli-resource-paired.ts)と [C 製の測定器](https://github.com/ubugeeei-prod/vize/blob/08c6f418db486c68bd44927aa4983967ec87cf13/tools/benchmarks/observers/command-rusage.c)で、実際のコマンドと検証条件を確認できます。

再現には[同じリビジョンのワークフロー](https://github.com/ubugeeei-prod/vize/blob/08c6f418db486c68bd44927aa4983967ec87cf13/.github/workflows/03-xray-runtime-calibration.yml)を使用します。診断用ブランチでは登録済みのファイル名を使っていますが、測定対象はトレースを付けない公開バイナリです。製品ソースの差分は scoped CSS の実装と回帰テストだけであることを測定前に確認しています。
