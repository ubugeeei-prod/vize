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

**测量时间:** 2026-12-06T14:14:44.313Z · **运行环境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **测量次数 / 预热次数:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47658407031) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

编译、lint 和格式化使用记录中的单线程配置。lint 比较 ESLint Vue recommended API 与 Vize ecosystem CLI，包含记录中的规则排除；规则集和启动边界不同。构建保留记录中的配置：Vite 一次预编译全部输入，而非使用默认分块。完整快照保留并行扩展和全部配置。可移植编译对两种工具均使用单线程顺序循环。

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-zh-CN-light.svg" alt="Vize 与现有工具对比" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-zh-CN-dark.svg" alt="Vize 与现有工具对比" width="720">
</p>

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较                                       |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | ------------------------------------------ |
| SFC 编译                                         | 15,000 | @vue/compiler-sfc (1T) | 16.76s       | 3.28s     | 5.1× 更快                                  |
| 大型 SFC 编译                                    | 1      | @vue/compiler-sfc (1T) | 169.0ms      | 35.2ms    | 4.8× 更快                                  |
| 大型 SFC 类型检查                                | 1      | vue-tsc                | 2.90s        | 435.3ms   | 6.7× 更快                                  |
| Lint                                             | 15,000 | eslint-plugin-vue (1T) | 97.46s       | 6.28s     | 15.5× 更快                                 |
| 格式化                                           | 15,000 | Prettier CLI           | 145.13s      | 4.04s     | 35.9× 更快                                 |
| 类型检查 (tsrs --fast + Vize Content Mapper)     | 500    | vue-tsc                | 7.70s        | 223.7ms   | 诊断结果不一致，不可比较 (450 vs 0 条诊断) |
| Vite 构建                                        | 1,000  | @vitejs/plugin-vue     | 1.31s        | 477.8ms   | 2.7× 更快                                  |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 115.6ms      | 109.6ms   | 1.1× 更快                                  |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 909.2ms      | 480.6ms   | 1.9× 更快                                  |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 632.1ms      | 317.3ms   | 2.0× 更快                                  |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 6.3ms        | 22.3ms    | 3.5× 更慢                                  |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 3.9ms        | 2.6ms     | 1.5× 更快                                  |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.6ms        | 26.4ms    | 7.3× 更慢                                  |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 1.01s        | 441.2ms   | 2.3× 更快                                  |
| Nuxt 构建                                        | 500    | Nuxt default compiler  | 3.62s        | 3.15s     | 1.2× 更快                                  |
| Musea                                            | 240    | —                      | n/a          | 118.5ms   | 不可比较                                   |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-zh-CN-light.svg" alt="包括较慢步骤在内的全部实测步骤。每行以较慢的工具为基准。" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-zh-CN-dark.svg" alt="包括较慢步骤在内的全部实测步骤。每行以较慢的工具为基准。" width="720">
</p>

**Type check: 诊断结果不一致，不可比较.** 以下为诊断数 / 退出状态。同一引擎内的诊断结果也不同，因此仅保留实测时间，不公布加速比或引擎内排名。错误注入测试通过不代表检查等价。

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

比较值是现有工具的耗时除以 Vize 的耗时。所有测得的任务均予以展示，包括 Vize 较慢的任务。完整快照还包含未通过验证的比较工具，以及没有对应现有工具的 Musea 阶段。

类型检查速度比比较 Vize 与 vue-tsc，即 Vue 项目当前实际使用的类型检查器。vue-tsc 运行 JavaScript 版 TypeScript 编译器，而 Vize 运行原生 tsgo，因此该比值涵盖整条工具链，而非仅 Vue 层；完整快照中按引擎类别分组的表格会在同一引擎内部排名，用于单独衡量 Vue 层。每次计时都通过诊断工作验证，但不同工具的诊断覆盖范围并不相同。这些比值不代表准确性相同，也不代表相对于旧版 Vize 的性能提升。未通过验证的比较工具不发布耗时或排名。

[完整方法、配置与原始样本](./architecture/performance-blacksmith.md)

## 类型检查 · 500 SFC

各行使用相同的生成 SFC、严格模板和植入错误检测。各配置保留其工作线程策略，线程数和 --fast 分行列出。CPU 包含已回收的子进程；RSS 是最大单个进程的峰值，并非进程树总内存。每次 Vize check 使用空应用缓存，不清空 OS 缓存。部分行的诊断结果不同；仅在诊断结果相同的行之间公布速度比。

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-zh-CN-light.svg" alt="类型检查 · 500 个 SFC" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-zh-CN-dark.svg" alt="类型检查 · 500 个 SFC" width="720">
</p>

| 命令 / 映射器                      | 配置                             | 耗时 p50 | CPU p50 | 峰值 RSS p50 | 诊断数 |
| ---------------------------------- | -------------------------------- | -------- | ------- | ------------ | ------ |
| vue-tsc                            | default                          | 7.70s    | 11.92s  | 1306 MiB     | 450    |
| Vize check (1T)                    | --servers 1, RAYON_NUM_THREADS=1 | 637.8ms  | 2.96s   | 572 MiB      | 0      |
| Vize check (max)                   | auto servers                     | 507.8ms  | 4.25s   | 151 MiB      | 0      |
| Vize check (--checkers 4)          | --checkers 4                     | 462.6ms  | 5.61s   | 181 MiB      | 0      |
| Vize check (--checkers 8)          | --checkers 8                     | 457.0ms  | 5.59s   | 261 MiB      | 0      |
| Vize check (--checkers 16)         | --checkers 16                    | 456.9ms  | 5.43s   | 452 MiB      | 0      |
| Vize check (--checkers 32)         | --checkers 32                    | 499.2ms  | 5.64s   | 833 MiB      | 0      |
| tsgo + Vize mapper                 | default                          | 258.4ms  | 1.87s   | 227 MiB      | 0      |
| tsgo + Vize mapper (--checkers 4)  | --checkers 4                     | 257.6ms  | 1.69s   | 229 MiB      | 0      |
| tsgo + Vize mapper (--checkers 8)  | --checkers 8                     | 251.8ms  | 1.89s   | 231 MiB      | 0      |
| tsgo + Vize mapper (--checkers 16) | --checkers 16                    | 257.3ms  | 1.98s   | 248 MiB      | 0      |
| tsgo + Vize mapper (--checkers 32) | --checkers 32                    | 263.3ms  | 2.19s   | 272 MiB      | 0      |
| tsgo + Vue mapper                  | default                          | 2.90s    | 6.53s   | 532 MiB      | 450    |
| tsgo + Vue mapper (--checkers 4)   | --checkers 4                     | 2.87s    | 6.52s   | 538 MiB      | 450    |
| tsgo + Vue mapper (--checkers 8)   | --checkers 8                     | 2.83s    | 6.71s   | 529 MiB      | 450    |
| tsgo + Vue mapper (--checkers 16)  | --checkers 16                    | 2.79s    | 7.28s   | 532 MiB      | 450    |
| tsgo + Vue mapper (--checkers 32)  | --checkers 32                    | 2.76s    | 8.68s   | 622 MiB      | 450    |
| tsrs + Vize mapper                 | default                          | 225.3ms  | 720.0ms | 175 MiB      | 0      |
| tsrs + Vize mapper (--fast)        | --fast                           | 223.7ms  | 800.0ms | 177 MiB      | 0      |
| tsrs + Vue mapper                  | default                          | 2.79s    | 4.65s   | 529 MiB      | 450    |
| tsrs + Vue mapper (--fast)         | --fast                           | 2.70s    | 4.84s   | 533 MiB      | 450    |

tsgo: `Version 7.1.1-rc` · tsrs: `Version 7.1.1-rc (tsrs 7.1.0-rc.1, microsoft/TypeScript@752806420946)` · @vue/content-mapper: `4.0.0-alpha.8` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[精确的软件包版本](https://github.com/ubugeeei-prod/vize/tree/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6/tools/benchmarks) · [完整方法、配置与原始样本](./architecture/performance-blacksmith.md)

## 公开 npm 版本：可移植工作负载: Linux · 0.853.0

**测量时间:** 2026-12-06T14:16:52.760Z · **运行环境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**精确的软件包版本:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较      |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | --------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 59.2ms       | 21.7ms    | 2.7× 更快 |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 291.2ms      | 153.8ms   | 1.9× 更快 |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 100.3ms      | 108.5ms   | 1.1× 更慢 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 847.1ms      | 434.2ms   | 2.0× 更快 |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 583.0ms      | 286.9ms   | 2.0× 更快 |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 8.5ms        | 10.0ms    | 1.2× 更慢 |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 3.4ms        | 2.2ms     | 1.6× 更快 |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.6ms        | 23.4ms    | 6.4× 更慢 |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 969.9ms      | 418.1ms   | 2.3× 更快 |

## 公开 npm 版本：可移植工作负载: macOS · 0.853.0

**测量时间:** 2026-12-06T14:16:54.452Z · **运行环境:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**精确的软件包版本:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较      |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | --------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 42.8ms       | 18.0ms    | 2.4× 更快 |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 216.1ms      | 170.6ms   | 1.3× 更快 |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 61.9ms       | 69.6ms    | 1.1× 更慢 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 612.1ms      | 411.0ms   | 1.5× 更快 |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 400.9ms      | 281.3ms   | 1.4× 更快 |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 0.7ms        | 3.9ms     | 5.8× 更慢 |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 10.1ms       | 6.4ms     | 1.6× 更快 |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 9.4ms        | 50.6ms    | 5.4× 更慢 |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 618.2ms      | 428.8ms   | 1.4× 更快 |

## 公开 npm 版本：可移植工作负载: Windows · 0.853.0

**测量时间:** 2026-12-06T14:17:37.813Z · **运行环境:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**精确的软件包版本:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较      |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | --------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 139.8ms      | 29.4ms    | 4.8× 更快 |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 648.4ms      | 343.1ms   | 1.9× 更快 |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 107.1ms      | 92.1ms    | 1.2× 更快 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 1.21s        | 664.5ms   | 1.8× 更快 |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 863.9ms      | 388.1ms   | 2.2× 更快 |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 26.0ms       | 29.2ms    | 1.1× 更慢 |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 5.1ms        | 2.8ms     | 1.8× 更快 |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.7ms        | 28.9ms    | 7.9× 更慢 |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 1.39s        | 553.4ms   | 2.5× 更快 |

## 如何解读结果

完整套件在 Linux 上运行。macOS 和 Windows 仅运行可移植的编译、Vite 构建和开发服务器任务，使用从公开 npm 注册表安装的指定版本。请比较同一行中的工具，不要直接比较不同运行环境、版本或任务的耗时。

开发服务器在独立进程中从空缓存启动。请求遵循转换后的 SFC 导入路径，包括 Vize 的 ?vue&vize URL。只有组件编辑、共享类型编辑及还原后的 client 和 SSR 输出均为最新状态，才接受计时结果。钩子时间和重新提供输出的时间是编辑流程的不同部分，并非浏览器可见的完整 HMR 延迟。

[完整方法、配置与原始样本](./architecture/performance-blacksmith.md)
