export const SHOWCASE_LOCALES = {
  en: {
    title: "Benchmarks",
    intro:
      "See where Vize saves time, and where it still takes longer. These are measured synthetic workloads; your app may behave differently.",
    linux: "Linux: full toolchain",
    portable: "Public npm release: portable workloads",
    methods: "How to read these results",
    evidence: "Full methodology, variants and raw samples",
    source: "Built from source at the recorded commit. The build's own version string is",
    date: "Measured",
    runner: "Runner",
    sample: "Measured runs / warmups",
    versions: "Exact package versions",
    columns: ["Workload", "Files", "Existing tool", "Existing", "Vize", "Comparison"],
    faster: "faster",
    slower: "slower",
    even: "about even",
    unavailable: "unavailable",
    ratio:
      "Each comparison is existing-tool time divided by Vize time. Every measured row is shown, including slower rows. The complete snapshot also includes rejected comparators and Musea stages, which have no equivalent incumbent.",
    parallel:
      "Compiler, lint and format rows use the recorded single-thread configurations. Lint compares ESLint Vue recommended (API) with Vize ecosystem (CLI), with the recorded rule exclusions; rule sets and startup boundaries differ. Build rows retain the recorded benchmark configuration: the Vite row precompiles the entire input in one batch, rather than default chunks. Parallel scaling and every configuration remain in the full snapshot. Portable compilation uses a sequential single-thread loop for both tools.",
    scope:
      "The full suite runs on Linux. macOS and Windows run only portable compile, Vite build and dev-server workloads, using packages installed from the public npm registry at the named release. Compare tools within a row; do not compare timings across runners, versions or workloads.",
    dev: "Dev servers start with fresh caches in separate processes. Requests follow the transformed SFC imports, including Vize's ?vue&vize URLs. Component edits, shared-type edits and restorations must produce current client and SSR output before their timings are accepted. Hook time and output-serving time measure separate parts of an edit, not browser-visible HMR latency.",
    chart:
      "Time within each workload; shorter is faster. Bar widths are normalized separately for each row.",
    baseline: "Existing",
    raw: "Raw JSON",
    lock: "npm lock",
    sourceLink: "Source commit",
  },
  ja: {
    title: "ベンチマーク",
    intro:
      "Vize が時間を短縮できる処理と、まだ時間がかかる処理を実測で確認できます。人工的に生成したワークロードの結果であり、実際のアプリでは異なる場合があります。",
    linux: "Linux: ツールチェーン全体",
    portable: "公開 npm リリース: 移植可能なワークロード",
    methods: "結果の読み方",
    evidence: "計測方法・全バリアント・生のサンプル",
    source: "記録されたコミットからビルドしています。ビルド自身が返すバージョン表記:",
    date: "計測日時",
    runner: "実行環境",
    sample: "計測回数 / ウォームアップ回数",
    versions: "パッケージの正確なバージョン",
    columns: ["処理", "ファイル数", "既存ツール", "既存ツールの時間", "Vize の時間", "比較"],
    faster: "高速",
    slower: "低速",
    even: "ほぼ同等",
    unavailable: "比較不可",
    ratio:
      "比較値は、既存ツールの時間を Vize の時間で割ったものです。Vize が遅かった処理もすべて掲載しています。詳細スナップショットには、検証を通過しなかった比較ツールや、対応する既存ツールがない Musea の各段階も記録しています。",
    parallel:
      "コンパイル・lint・format は両ツールの 1 thread 設定を使います。lint は記録されたルール除外を含め、ESLint Vue recommended の API と Vize ecosystem の CLI を比較しており、ルール集合と起動処理の計測範囲は異なります。ビルドは記録された計測設定を使い、Vite は標準の分割サイズではなく入力全体を 1 batch で事前コンパイルします。並列スケーリングと全設定は詳細スナップショットに残しています。移植可能なコンパイルは両ツールとも 1 thread の逐次ループです。",
    scope:
      "全スイートは Linux で実行します。macOS と Windows では、記載した公開 npm リリースをインストールし、移植可能なコンパイル・Vite ビルド・開発サーバーの計測のみを行います。同じ行のツール同士を比較してください。実行環境・バージョン・処理が異なる時間は直接比較できません。",
    dev: "開発サーバーは別々のプロセスで、空のキャッシュから起動します。変換後の SFC の import 先を要求し、Vize では ?vue&vize の URL を使います。コンポーネント編集・共有型編集・元に戻す操作のすべてで、client と SSR に最新の出力が届くことを確認してから時間を採用します。フックと出力の再配信は編集処理の別々の部分であり、ブラウザーに反映されるまでの HMR 全体の時間ではありません。",
    chart: "各処理の時間です。短いほど高速です。バーの幅は行ごとに正規化しています。",
    baseline: "既存ツール",
    raw: "生の JSON",
    lock: "npm ロックファイル",
    sourceLink: "ソースコミット",
  },
  "zh-CN": {
    title: "基准测试",
    intro:
      "查看 Vize 在哪些任务中节省时间，在哪些任务中仍然较慢。这些数据来自合成工作负载，实际应用的结果可能不同。",
    linux: "Linux：完整工具链",
    portable: "公开 npm 版本：可移植工作负载",
    methods: "如何解读结果",
    evidence: "完整方法、配置与原始样本",
    source: "从记录的提交构建。构建自身报告的版本字符串为",
    date: "测量时间",
    runner: "运行环境",
    sample: "测量次数 / 预热次数",
    versions: "精确的软件包版本",
    columns: ["任务", "文件数", "现有工具", "现有工具耗时", "Vize 耗时", "比较"],
    faster: "更快",
    slower: "更慢",
    even: "基本持平",
    unavailable: "不可比较",
    ratio:
      "比较值是现有工具的耗时除以 Vize 的耗时。所有测得的任务均予以展示，包括 Vize 较慢的任务。完整快照还包含未通过验证的比较工具，以及没有对应现有工具的 Musea 阶段。",
    parallel:
      "编译、lint 和格式化使用记录中的单线程配置。lint 比较 ESLint Vue recommended API 与 Vize ecosystem CLI，包含记录中的规则排除；规则集和启动边界不同。构建保留记录中的配置：Vite 一次预编译全部输入，而非使用默认分块。完整快照保留并行扩展和全部配置。可移植编译对两种工具均使用单线程顺序循环。",
    scope:
      "完整套件在 Linux 上运行。macOS 和 Windows 仅运行可移植的编译、Vite 构建和开发服务器任务，使用从公开 npm 注册表安装的指定版本。请比较同一行中的工具，不要直接比较不同运行环境、版本或任务的耗时。",
    dev: "开发服务器在独立进程中从空缓存启动。请求遵循转换后的 SFC 导入路径，包括 Vize 的 ?vue&vize URL。只有组件编辑、共享类型编辑及还原后的 client 和 SSR 输出均为最新状态，才接受计时结果。钩子时间和重新提供输出的时间是编辑流程的不同部分，并非浏览器可见的完整 HMR 延迟。",
    chart: "每项任务的耗时，越短越快。条形宽度在每行内单独归一化。",
    baseline: "现有工具",
    raw: "原始 JSON",
    lock: "npm 锁文件",
    sourceLink: "源代码提交",
  },
  fr: {
    title: "Benchmarks",
    intro:
      "Découvrez les tâches où Vize fait gagner du temps et celles où il reste plus lent. Ces mesures utilisent des charges synthétiques ; votre application peut se comporter autrement.",
    linux: "Linux : chaîne complète",
    portable: "Version npm publique : charges portables",
    methods: "Lire les résultats",
    evidence: "Méthodologie, variantes et échantillons bruts",
    source:
      "Compilation depuis le commit indiqué. La chaîne de version renvoyée par cette compilation est",
    date: "Mesuré le",
    runner: "Environnement",
    sample: "Mesures / préchauffages",
    versions: "Versions exactes des paquets",
    columns: ["Tâche", "Fichiers", "Outil existant", "Existant", "Vize", "Comparaison"],
    faster: "plus rapide",
    slower: "plus lent",
    even: "équivalent",
    unavailable: "indisponible",
    ratio:
      "Chaque rapport est le temps de l’outil existant divisé par celui de Vize. Toutes les tâches mesurées sont affichées, y compris les plus lentes avec Vize. L’instantané complet contient aussi les comparateurs rejetés et les étapes Musea, sans équivalent existant.",
    parallel:
      "Compilation, lint et formatage utilisent les configurations monothread enregistrées. Le lint compare l’API ESLint Vue recommended au CLI Vize ecosystem, avec les exclusions de règles indiquées ; règles et périmètres de démarrage diffèrent. Les builds conservent la configuration mesurée : Vite précompile toutes les entrées en un lot, au lieu des blocs par défaut. L’instantané complet conserve les mesures parallèles et toutes les configurations. La compilation portable utilise une boucle séquentielle monothread pour les deux outils.",
    scope:
      "La suite complète tourne sous Linux. macOS et Windows exécutent seulement les tâches portables de compilation, de build Vite et de serveur de développement, avec les paquets de la version indiquée installés depuis le registre npm public. Comparez les outils d’une même ligne, pas les temps entre machines, versions ou tâches.",
    dev: "Chaque serveur démarre dans son propre processus avec des caches vides. Les requêtes suivent les imports SFC transformés, dont les URL ?vue&vize de Vize. Les modifications de composant, de type partagé et leurs annulations doivent fournir des sorties client et SSR à jour avant validation des temps. Les hooks et la remise à disposition des sorties sont des étapes distinctes, pas la latence HMR visible dans le navigateur.",
    chart:
      "Temps par tâche : une barre plus courte est plus rapide. Les largeurs sont normalisées séparément sur chaque ligne.",
    baseline: "Existant",
    raw: "JSON brut",
    lock: "Verrou npm",
    sourceLink: "Commit source",
  },
  "pt-BR": {
    title: "Benchmarks",
    intro:
      "Veja em quais tarefas o Vize economiza tempo e em quais ainda demora mais. Os dados vêm de cargas sintéticas; sua aplicação pode ter resultados diferentes.",
    linux: "Linux: cadeia completa",
    portable: "Versão pública no npm: cargas portáveis",
    methods: "Como ler os resultados",
    evidence: "Metodologia, variantes e amostras brutas",
    source: "Compilado a partir do commit registrado. A versão informada pela própria compilação é",
    date: "Medição",
    runner: "Ambiente",
    sample: "Medições / aquecimentos",
    versions: "Versões exatas dos pacotes",
    columns: ["Tarefa", "Arquivos", "Ferramenta existente", "Existente", "Vize", "Comparação"],
    faster: "mais rápido",
    slower: "mais lento",
    even: "equivalente",
    unavailable: "indisponível",
    ratio:
      "Cada razão é o tempo da ferramenta existente dividido pelo tempo do Vize. Todas as tarefas medidas aparecem, inclusive aquelas em que o Vize foi mais lento. O snapshot completo também inclui comparadores rejeitados e etapas do Musea, sem ferramenta equivalente.",
    parallel:
      "Compilação, lint e formatação usam as configurações registradas de uma thread. O lint compara a API ESLint Vue recommended ao CLI Vize ecosystem, com as exclusões de regras registradas; regras e limites de inicialização diferem. Builds mantêm a configuração medida: o Vite pré-compila toda a entrada em um lote, em vez dos blocos padrão. O snapshot completo preserva as medições paralelas e todas as configurações. A compilação portável usa um loop sequencial de uma thread para ambas as ferramentas.",
    scope:
      "A suíte completa roda no Linux. macOS e Windows executam apenas as cargas portáveis de compilação, build do Vite e servidor de desenvolvimento, com os pacotes da versão indicada instalados pelo registro público do npm. Compare ferramentas na mesma linha, sem comparar diretamente tempos entre ambientes, versões ou tarefas.",
    dev: "Cada servidor inicia em um processo separado com caches vazios. As requisições seguem os imports SFC transformados, incluindo as URLs ?vue&vize do Vize. Edições de componentes, de tipos compartilhados e suas restaurações precisam produzir saídas client e SSR atualizadas antes de aceitar os tempos. O tempo dos hooks e o de servir as saídas medem partes distintas da edição, não a latência HMR vista no navegador.",
    chart:
      "Tempo em cada tarefa: uma barra menor é mais rápida. As larguras são normalizadas separadamente por linha.",
    baseline: "Existente",
    raw: "JSON bruto",
    lock: "Lockfile npm",
    sourceLink: "Commit do código",
  },
};

export type ShowcaseLocale = keyof typeof SHOWCASE_LOCALES;
