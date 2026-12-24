---
title: 基准测试
description: "查看 Vize 在哪些任务中节省时间，在哪些任务中仍然较慢。这些数据来自合成工作负载，实际应用的结果可能不同。"
---

<!-- Reviewed translation; source: benchmarks.md; scope: complete document -->

# 基准测试

<!-- Generated from benchmark JSON. Do not edit numbers by hand. -->

查看 Vize 在哪些任务中节省时间，在哪些任务中仍然较慢。这些数据来自合成工作负载，实际应用的结果可能不同。

## Linux：完整工具链

<a id="sfc-compile"></a>

从记录的提交构建。构建自身报告的版本字符串为 `vize 0.474.0-dev`.

**测量时间:** 2026-12-24T04:23:48.540Z · **运行环境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **测量次数 / 预热次数:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/51506495382) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/8465548a486ad6fdee1bf53b596616346b893600) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

编译、lint 和格式化使用记录中的单线程配置。lint 比较 ESLint Vue recommended API 与 Vize ecosystem CLI，包含记录中的规则排除；规则集和启动边界不同。构建保留记录中的配置：Vite 一次预编译全部输入，而非使用默认分块。完整快照保留并行扩展和全部配置。可移植编译对两种工具均使用单线程顺序循环。

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-zh-CN-light.svg" alt="Vize 与现有工具对比" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-zh-CN-dark.svg" alt="Vize 与现有工具对比" width="720">
</p>

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较        |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | ----------- |
| SFC 编译                                         | 15,000 | @vue/compiler-sfc (1T) | 17.52s       | 3.41s     | 5.1× 更快   |
| 大型 SFC 编译                                    | 1      | @vue/compiler-sfc (1T) | 195.7ms      | 33.8ms    | 5.8× 更快   |
| 大型 SFC 类型检查                                | 1      | vue-tsc                | 3.34s        | 489.2ms   | 6.8× 更快   |
| Lint                                             | 15,000 | eslint-plugin-vue (1T) | 109.34s      | 5.32s     | 20.6× 更快  |
| 格式化                                           | 15,000 | Prettier CLI           | 159.07s      | 4.33s     | 36.7× 更快  |
| 类型检查 (tsc 7 + Vize mapper)                   | 15,000 | vue-tsc                | 261.99s      | 2.55s     | 102.8× 更快 |
| Vite 构建                                        | 5,000  | @vitejs/plugin-vue     | 7.45s        | 3.56s     | 2.1× 更快   |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 99.4ms       | 108.9ms   | 1.1× 更慢   |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 958.9ms      | 524.9ms   | 1.8× 更快   |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 696.2ms      | 374.5ms   | 1.9× 更快   |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 9.8ms        | 26.9ms    | 2.8× 更慢   |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 4.1ms        | 2.5ms     | 1.6× 更快   |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.8ms        | 31.1ms    | 8.1× 更慢   |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 1.12s        | 515.8ms   | 2.2× 更快   |
| Nuxt 构建                                        | 2,000  | Nuxt default compiler  | 8.83s        | 7.28s     | 1.2× 更快   |
| Musea                                            | 240    | —                      | n/a          | 127.1ms   | 不可比较    |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-zh-CN-light.svg" alt="每个步骤的时间刻度不同。请仅在同一步骤内比较条形长度。" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-zh-CN-dark.svg" alt="每个步骤的时间刻度不同。请仅在同一步骤内比较条形长度。" width="720">
</p>

比较值是现有工具的耗时除以 Vize 的耗时。所有测得的任务均予以展示，包括 Vize 较慢的任务。完整快照还包含未通过验证的比较工具，以及没有对应现有工具的 Musea 阶段。

类型检查速度比比较 Vize 与 vue-tsc，即 Vue 项目当前实际使用的类型检查器。vue-tsc 运行 JavaScript 版 TypeScript 编译器，而 Vize 运行原生 tsgo，因此该比值涵盖整条工具链，而非仅 Vue 层；完整快照中按引擎类别分组的表格会在同一引擎内部排名，用于单独衡量 Vue 层。每次计时都通过诊断工作验证，但不同工具的诊断覆盖范围并不相同。这些比值不代表准确性相同，也不代表相对于旧版 Vize 的性能提升。未通过验证的比较工具不发布耗时或排名。

[完整方法、配置与原始样本](./architecture/performance-blacksmith.md)

## 类型检查 · 15,000 SFC

各行使用相同的生成 SFC、严格模板和植入错误检测。各配置保留其工作线程策略，线程数和 --fast 分行列出。CPU 包含已回收的子进程；RSS 是最大单个进程的峰值，并非进程树总内存。每次 Vize check 使用空应用缓存，不清空 OS 缓存。各行报告相同的 0 条诊断和相同的退出状态，因此耗时比较的是相同的检查工作。vue-tsc 在此语料上会耗尽 Node 的默认堆，因此类型检查任务中的所有 Node 进程均以 `NODE_OPTIONS=--max-old-space-size=65536` 运行；原生检查器不受影响。

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-zh-CN-light.svg" alt="类型检查 · 15,000 个 SFC" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-zh-CN-dark.svg" alt="类型检查 · 15,000 个 SFC" width="720">
</p>

| 命令 / 映射器               | 配置                             | 耗时 p50 | CPU p50 | 峰值 RSS p50 | 诊断数 |
| --------------------------- | -------------------------------- | -------- | ------- | ------------ | ------ |
| vue-tsc                     | default                          | 261.99s  | 404.54s | 25924 MiB    | 0      |
| Vize check (1T)             | --servers 1, RAYON_NUM_THREADS=1 | 12.22s   | 85.44s  | 12174 MiB    | 0      |
| Vize check (max)            | auto servers                     | 8.07s    | 82.59s  | 12363 MiB    | 0      |
| tsc 7 + Vize mapper         | default                          | 2.55s    | 42.01s  | 4555 MiB     | 0      |
| tsc 7 + Vue mapper          | default                          | 65.94s   | 188.17s | 14371 MiB    | 0      |
| bun check + Vize mapper     | default                          | 3.13s    | 19.51s  | 2243 MiB     | 0      |
| bun check + Vue mapper      | default                          | 55.08s   | 122.78s | 5267 MiB     | 0      |
| tsrs + Vize mapper          | default                          | 1.77s    | 14.84s  | 2465 MiB     | 0      |
| tsrs + Vize mapper (--fast) | --fast                           | 1.73s    | 15.34s  | 2479 MiB     | 0      |
| tsrs + Vue mapper           | default                          | 58.53s   | 95.76s  | 7371 MiB     | 0      |
| tsrs + Vue mapper (--fast)  | --fast                           | 55.44s   | 98.72s  | 7462 MiB     | 0      |

tsc 7: `Version 7.1.2` · bun: `1.5.0` · tsrs: `Version 7.1.2 (tsrs 7.1.0, microsoft/TypeScript@715a8bf8d11b)` · @vue/content-mapper: `4.0.0-alpha.17` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[精确的软件包版本](https://github.com/ubugeeei-prod/vize/tree/8465548a486ad6fdee1bf53b596616346b893600/tools/benchmarks) · [完整方法、配置与原始样本](./architecture/performance-blacksmith.md)

## 公开 npm 版本：可移植工作负载: Linux · 0.857.0

**测量时间:** 2026-12-07T04:47:44.234Z · **运行环境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**精确的软件包版本:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较       |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | ---------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 58.0ms       | 22.1ms    | 2.6× 更快  |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 295.3ms      | 162.0ms   | 1.8× 更快  |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 106.9ms      | 110.4ms   | 1.03× 更慢 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 860.0ms      | 425.1ms   | 2.0× 更快  |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 590.4ms      | 283.7ms   | 2.1× 更快  |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 9.2ms        | 9.9ms     | 1.1× 更慢  |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 3.6ms        | 2.2ms     | 1.7× 更快  |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.5ms        | 22.9ms    | 6.5× 更慢  |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 978.4ms      | 423.7ms   | 2.3× 更快  |

## 公开 npm 版本：可移植工作负载: macOS · 0.857.0

**测量时间:** 2026-12-07T04:48:17.612Z · **运行环境:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**精确的软件包版本:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较      |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | --------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 41.5ms       | 17.4ms    | 2.4× 更快 |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 208.3ms      | 175.9ms   | 1.2× 更快 |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 61.1ms       | 68.2ms    | 1.1× 更慢 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 602.9ms      | 397.3ms   | 1.5× 更快 |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 383.2ms      | 275.4ms   | 1.4× 更快 |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 0.8ms        | 3.8ms     | 4.6× 更慢 |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 9.8ms        | 6.1ms     | 1.6× 更快 |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 9.3ms        | 49.0ms    | 5.3× 更慢 |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 600.7ms      | 416.2ms   | 1.4× 更快 |

## 公开 npm 版本：可移植工作负载: Windows · 0.857.0

**测量时间:** 2026-12-07T04:48:55.514Z · **运行环境:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**精确的软件包版本:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较      |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | --------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 139.8ms      | 25.9ms    | 5.4× 更快 |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 620.9ms      | 352.4ms   | 1.8× 更快 |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 105.7ms      | 90.1ms    | 1.2× 更快 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 1.21s        | 677.4ms   | 1.8× 更快 |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 839.0ms      | 386.2ms   | 2.2× 更快 |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 17.9ms       | 23.5ms    | 1.3× 更慢 |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 5.3ms        | 2.7ms     | 1.9× 更快 |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.6ms        | 30.5ms    | 8.5× 更慢 |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 1.35s        | 536.0ms   | 2.5× 更快 |

## 如何解读结果

完整套件在 Linux 上运行。macOS 和 Windows 仅运行可移植的编译、Vite 构建和开发服务器任务，使用从公开 npm 注册表安装的指定版本。请比较同一行中的工具，不要直接比较不同运行环境、版本或任务的耗时。

开发服务器在独立进程中从空缓存启动。请求遵循转换后的 SFC 导入路径，包括 Vize 的 ?vue&vize URL。只有组件编辑、共享类型编辑及还原后的 client 和 SSR 输出均为最新状态，才接受计时结果。钩子时间和重新提供输出的时间是编辑流程的不同部分，并非浏览器可见的完整 HMR 延迟。

[完整方法、配置与原始样本](./architecture/performance-blacksmith.md)
