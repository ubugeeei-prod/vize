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

**测量时间:** 2026-12-02T06:51:16.091Z · **运行环境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46826004440) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

编译、lint 和格式化使用记录中的单线程配置。lint 比较 ESLint Vue recommended API 与 Vize ecosystem CLI，包含记录中的规则排除；规则集和启动边界不同。构建保留记录中的配置：Vite 一次预编译全部输入，而非使用默认分块。完整快照保留并行扩展和全部配置。可移植编译对两种工具均使用单线程顺序循环。

每项任务的耗时，越短越快。条形宽度在每行内单独归一化。

<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/tool-comparison-zh-CN-mobile.svg"><img src="/benchmarks/tool-comparison-zh-CN.svg" alt="每项任务的耗时，越短越快。条形宽度在每行内单独归一化。" style="width:100%;height:auto"></picture>

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较                                       |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | ------------------------------------------ |
| SFC 编译                                         | 15,000 | @vue/compiler-sfc (1T) | 15.78s       | 3.22s     | 4.9× 更快                                  |
| 大型 SFC 编译                                    | 1      | @vue/compiler-sfc (1T) | 173.8ms      | 34.0ms    | 5.1× 更快                                  |
| 大型 SFC 类型检查                                | 1      | vue-tsc                | 2.75s        | 429.1ms   | 6.4× 更快                                  |
| Lint                                             | 15,000 | eslint-plugin-vue (1T) | 96.52s       | 6.17s     | 15.6× 更快                                 |
| 格式化                                           | 15,000 | Prettier CLI           | 140.11s      | 3.94s     | 35.6× 更快                                 |
| 类型检查                                         | 500    | vue-tsc                | 7.20s        | 498.5ms   | 诊断结果不一致，不可比较 (450 vs 0 条诊断) |
| Vite 构建                                        | 1,000  | @vitejs/plugin-vue     | 1.27s        | 473.3ms   | 2.7× 更快                                  |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 115.4ms      | 101.6ms   | 1.1× 更快                                  |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 879.4ms      | 438.2ms   | 2.0× 更快                                  |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 619.1ms      | 317.4ms   | 2.0× 更快                                  |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 6.5ms        | 33.3ms    | 5.1× 更慢                                  |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 4.3ms        | 2.7ms     | 1.6× 更快                                  |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.5ms        | 26.0ms    | 7.4× 更慢                                  |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 977.7ms      | 444.9ms   | 2.2× 更快                                  |
| Nuxt 构建                                        | 500    | Nuxt default compiler  | 3.54s        | 3.11s     | 1.1× 更快                                  |
| Musea                                            | 240    | —                      | n/a          | 119.8ms   | 不可比较                                   |

**Type check: 诊断结果不一致，不可比较.** 以下为诊断数 / 退出状态。同一引擎内的诊断结果也不同，因此仅保留实测时间，不公布加速比或引擎内排名。错误注入测试通过不代表检查等价。

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

比较值是现有工具的耗时除以 Vize 的耗时。所有测得的任务均予以展示，包括 Vize 较慢的任务。完整快照还包含未通过验证的比较工具，以及没有对应现有工具的 Musea 阶段。

类型检查速度比比较 Vize 与 vue-tsc，即 Vue 项目当前实际使用的类型检查器。vue-tsc 运行 JavaScript 版 TypeScript 编译器，而 Vize 运行原生 tsgo，因此该比值涵盖整条工具链，而非仅 Vue 层；完整快照中按引擎类别分组的表格会在同一引擎内部排名，用于单独衡量 Vue 层。每次计时都通过诊断工作验证，但不同工具的诊断覆盖范围并不相同。这些比值不代表准确性相同，也不代表相对于旧版 Vize 的性能提升。未通过验证的比较工具不发布耗时或排名。

[完整方法、配置与原始样本](./architecture/performance-blacksmith.md)

## 公开 npm 版本：可移植工作负载: Linux · 0.830.0

**测量时间:** 2026-12-02T07:53:43.344Z · **运行环境:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46835569125) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/8fee73b203d1d5f3ccead6890d1eff13bbb376a2) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**精确的软件包版本:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较      |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | --------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 56.3ms       | 21.3ms    | 2.6× 更快 |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 297.1ms      | 156.2ms   | 1.9× 更快 |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 93.1ms       | 114.3ms   | 1.2× 更慢 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 837.6ms      | 433.6ms   | 1.9× 更快 |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 589.2ms      | 286.2ms   | 2.1× 更快 |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 8.4ms        | 13.8ms    | 1.6× 更慢 |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 3.4ms        | 2.2ms     | 1.6× 更快 |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.6ms        | 24.0ms    | 6.6× 更慢 |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 964.7ms      | 421.4ms   | 2.3× 更快 |

## 公开 npm 版本：可移植工作负载: macOS · 0.830.0

**测量时间:** 2026-12-02T06:57:24.292Z · **运行环境:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46828422000) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**精确的软件包版本:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较      |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | --------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 41.7ms       | 16.9ms    | 2.5× 更快 |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 205.7ms      | 173.4ms   | 1.2× 更快 |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 62.2ms       | 67.0ms    | 1.1× 更慢 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 604.9ms      | 387.2ms   | 1.6× 更快 |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 380.2ms      | 275.1ms   | 1.4× 更快 |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 0.7ms        | 4.2ms     | 6.1× 更慢 |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 10.1ms       | 6.1ms     | 1.7× 更快 |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 9.2ms        | 49.1ms    | 5.3× 更慢 |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 608.1ms      | 425.1ms   | 1.4× 更快 |

## 公开 npm 版本：可移植工作负载: Windows · 0.830.0

**测量时间:** 2026-12-02T06:58:10.308Z · **运行环境:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **测量次数 / 预热次数:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46828422000) · [源代码提交](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [原始 JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**精确的软件包版本:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm 锁文件](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| 任务                                             | 文件数 | 现有工具               | 现有工具耗时 | Vize 耗时 | 比较      |
| ------------------------------------------------ | ------ | ---------------------- | ------------ | --------- | --------- |
| SFC 编译                                         | 1,000  | @vue/compiler-sfc (1T) | 157.1ms      | 24.7ms    | 6.4× 更快 |
| Vite build                                       | 1,000  | @vitejs/plugin-vue     | 615.0ms      | 353.3ms   | 1.7× 更快 |
| Vite dev：服务器启动                             | 1,000  | @vitejs/plugin-vue     | 105.6ms      | 86.0ms    | 1.2× 更快 |
| Vite dev：首次加载（client）                     | 1,000  | @vitejs/plugin-vue     | 1.26s        | 631.1ms   | 2.0× 更快 |
| Vite dev：首次加载（ssr）                        | 1,000  | @vitejs/plugin-vue     | 838.1ms      | 399.2ms   | 2.1× 更快 |
| Vite dev：组件编辑的热更新钩子                   | 1,000  | @vitejs/plugin-vue     | 21.4ms       | 27.5ms    | 1.3× 更慢 |
| Vite dev：组件编辑后重新提供（client + ssr）     | 1,000  | @vitejs/plugin-vue     | 4.9ms        | 3.3ms     | 1.5× 更快 |
| Vite dev：共享类型编辑的热更新钩子               | 1,000  | @vitejs/plugin-vue     | 3.6ms        | 29.3ms    | 8.3× 更慢 |
| Vite dev：共享类型编辑后重新提供（client + ssr） | 1,000  | @vitejs/plugin-vue     | 1.40s        | 547.5ms   | 2.6× 更快 |

## 如何解读结果

完整套件在 Linux 上运行。macOS 和 Windows 仅运行可移植的编译、Vite 构建和开发服务器任务，使用从公开 npm 注册表安装的指定版本。请比较同一行中的工具，不要直接比较不同运行环境、版本或任务的耗时。

开发服务器在独立进程中从空缓存启动。请求遵循转换后的 SFC 导入路径，包括 Vize 的 ?vue&vize URL。只有组件编辑、共享类型编辑及还原后的 client 和 SSR 输出均为最新状态，才接受计时结果。钩子时间和重新提供输出的时间是编辑流程的不同部分，并非浏览器可见的完整 HMR 延迟。

[完整方法、配置与原始样本](./architecture/performance-blacksmith.md)
