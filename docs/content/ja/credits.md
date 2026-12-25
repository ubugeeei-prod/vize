---
title: クレジット
description: Vize の開発を支える方々と、コミュニティからの協力への感謝。
---

<!-- Reviewed translation; source: credits.md -->

# クレジット

Vize の改善は、実際のアプリケーションや関連ツールで使い、問題や活用方法を共有してくださる方々に支えられています。
開発への参加や不具合の報告については、[コントリビュートのガイド](./contributing.md)を参照してください。

特に、以下の方々に感謝します。

- [Blacksmith](https://www.blacksmith.sh/): 高性能な CI/CD ランナーと Testbox の提供。実際のプロジェクトで、ベンチマークと互換性の検証を繰り返し実行できるよう支援してくださっています。
- [Mates Inc.](https://eng.mates.education/): 従業員である ubugeeei が勤務時間の一部を OSS に充てることへの理解と、同社の技術サイトのビルドへの Vize の採用。
- Anthropic: [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss) を通じた、Vize の継続的な OSS 開発への支援。
- [OpenAI Codex for Open Source](https://openai.com/form/codex-for-oss/): Vize の OSS 開発への過去の支援。この支援は 2026 年 9 月に終了しました。
- [dmnlk](https://github.com/dmnlk): Canon の型検査の高速化をはじめとする、継続的なコードの貢献と改善。Vize のコミッターとしてリポジトリへの Write 権限を付与しています。開発と保守を共に進めてくださっていることに感謝します。
- [かっこかり](https://github.com/kakkokari-gtyih): [Misskey](https://github.com/misskey-dev/misskey) でのコンパイラと Vite Plugin の継続的な検証と、実装の変更に合わせた不具合報告。Misskey は 586 個の SFC に約 10.3 万行の Vue コードを持つアプリケーションです（[報告](https://github.com/ubugeeei-prod/vize/discussions/71)）。
- [ushironoko](https://github.com/ushironoko): コンパイラ、リンター、CLI の不具合報告に加え、修正の参考実装や、難しい問題の再現用リポジトリの提供。
- [dannote](https://github.com/dannote): Vize を基盤とする Elixir 向けフロントエンドツールチェーン [Volt](https://hexdocs.pm/volt/readme.html) を通じた、Elixir コミュニティへの紹介。導入中に見つかった不足機能の報告と PR の提供。
- [umbrella22](https://github.com/umbrella22): 実際のプロジェクトでの Rspack Plugin の検証、ネイティブ CSS に関する不具合報告、Rspack 1.x と 2.x の互換性確認。古い環境の挙動を保ちながら新しいネイティブ CSS を使える既定値の検討にも協力してくださいました。
- [n13u](https://x.com/%5Fn13u%5F) と `#frontend_phpcon_do` チーム: Vize を使った Nuxt 製カンファレンスサイトの開発中の不具合報告から、本番環境での採用までの継続的な検証（[報告](https://x.com/%5Fn13u%5F/status/2061408599788892230?s=20)、[記事](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP)）。
- [yamanoku](https://github.com/yamanoku): アクセシビリティに関する意見と、Vue Fes Japan の登壇者サイトの移行での Vize の利用。v-tokyo Meetup #25 の LT メモに、その取り組みがまとめられています（[記事](https://scrapbox.io/yamanoku/%E3%81%A8%E3%81%82%E3%82%8B%E3%82%B5%E3%82%A4%E3%83%88%E3%81%8Ckingnize%E3%81%95%E3%82%8C%E3%82%8B%E3%81%BE%E3%81%A7%EF%BD%9ENuxt%E3%81%8B%E3%82%89vuerend_%26_Vize%E3%81%B8)）。
- [sevenc-nanashi](https://github.com/sevenc-nanashi): [VOICEVOX](https://github.com/VOICEVOX/voicevox) エディタを使った、コンパイラの正確さを高めるための検証と不具合報告。VOICEVOX は Electron を使い、128 個の SFC に約 2.6 万行の Vue コードを持つアプリケーションです（[報告](https://github.com/ubugeeei-prod/vize/discussions/955)）。
- [jvbianchi](https://github.com/jvbianchi): インポートしたジェネリックなスロットの型が失われる問題について、Vue と Nuxt の最小再現例を提供し、型チェッカーとリンターの修正や回帰テストにも貢献してくださいました。
- [Q16solver](https://github.com/Q16solver): Nuxt モノレポの Vue ツールチェーン（tsrs と content mapper による型チェック、ライブラリのビルド、Nuxt アプリのビルド）の Vize への移行と、`vue-tsc` との差分の精密な報告。ジェネリックコンポーネントや動的コンポーネント、インラインのコールバック props、イベントの型、宣言ファイルの出力まで、どの報告も最小限の再現付きで届けてくださっています。
- [naitokosuke](https://github.com/naitokosuke): コンパイラの SSR・Vapor 出力、リンタールール、Nuxt の SSR と本番ビルド、言語サーバー、VS Code 拡張、content mapper、Musea と、ツールチェーンのほぼ全域にわたる不具合報告。VS Code 拡張、インストールガイド、開発環境の修正も送ってくださいました。
- [FLPPPPPP](https://github.com/FLPPPPPP): Windows 上の `oxlint-vize` と型情報付き `vize lint`、インポートした `defineProps` / `defineEmits` 型、eslint-plugin-vue との差分（アクセシビリティ、スロット名、カスタムディレクティブ、bare string の allowlist、対象ファイルがないときの終了コード）まで、再現付きの不具合報告。
- [warflash](https://github.com/warflash): `defineProps<Props>()` がローカルの `type Props` ではなく、インポート先モジュールの `interface Props` を実行時 props にしてしまう不具合の再現付き報告。
- [wattanx](https://github.com/wattanx): プロジェクトへの Vize 導入を進め、Nuxt SSR でのスタイル未適用のちらつき、Vite 7 対応、Nuxt のルートの型、テストでのコンポーネントインスタンスの型など、見つかった問題を報告。
- [miyaoka](https://github.com/miyaoka): プロジェクトへの Vize 導入を進め、型チェックと content mapper（Options API コンポーネント、実行時 props、pnpm ワークスペースからのインポート、入れ子の `v-if` での型の絞り込み）やリンタールールについて、精度の高い報告。
- [Hal](https://github.com/Hal-Spidernight): 本番の Nuxt アプリで Vize を試し、`vize check`、content mapper、`vize fmt`、リンタールール、`nuxt generate` にわたる不足を報告。
- [naokihaba](https://github.com/naokihaba): プロジェクトへの Vize 導入を進め、`#imports` からインポートした `useTemplateRef` が `{}` と型付けされる問題などを報告。
- [nglmercer](https://github.com/nglmercer): 型チェッカー、JSX と TSRX、リンター、Vite と Nuxt の連携、CI と、ツールチェーンの幅広い範囲にわたる継続的なコードの貢献。マージ済みの PR は 40 件を超えます。content mapper と `oxlint-vize` の不具合も的確に報告してくださいました。

Vize を紹介し、情報を共有し、試してくださった皆様と、その活動に関わった方々にも感謝します。
こうした声が、ツールチェーンの役立つ場面や問題点を知り、次に改善する機能を考える助けになっています。

Vize は ubugeeei による個人の非営利 OSS プロジェクトで、MIT ライセンスで公開しています。
特定の企業が所有するものではなく、今後もオープンなプロジェクトとして続ける方針です。売却を目的にはしていません。
