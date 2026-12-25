---
title: 制作人员
description: 塑造了Vize的人们和社区反馈。
---

<!-- Generated translation; source: credits.md -->

# 制作人员名单

Vize是基于实际应用者的实际反馈而形成的
工具和生态系统实验。特别感谢：

- [Blacksmith](https://www.blacksmith.sh/)赞助高性能CI/CD运行器和测试盒基础设施，为Vize提供频繁运行基准测试和兼容性检查所需的计算能力。
- [Mates Inc.](https://eng.mates.education/) 为其员工 ubugeeei 提供了足以维持生活的收入与稳定，并在公司工程网站的构建中采用了 Vize。
- 感谢 Anthropic 通过 [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss) 支持 Vize 持续的开源开发。
- 也感谢 [OpenAI Codex for Open Source](https://openai.com/form/codex-for-oss/) 过去对 Vize 开源开发的支持。该支持已于 2026 年 9 月结束。
- 感谢 [dmnlk](https://github.com/dmnlk) 持续贡献代码和改进性能，尤其是在 Canon 类型检查器方面，并与我们一起开发和维护 Vize。作为 Vize 的提交者（committer），dmnlk 已获授仓库写入权限。
- [かっこかり](https://github.com/kakkokari-gtyih)用于在[Misskey](https://github.com/misskey-dev/misskey)上持续测试Vize编译器和Vite插件——这是一个Vue应用，拥有586个SFC中~103k行Vue——并在实现变化时及时发送报告（[report](https://github.com/ubugeeei-prod/vize/discussions/71)）。
- [ushironoko](https://github.com/ushironoko) 用于编写器、LINTER 和 CLI 端的修复报告，以及用于修复的参考实现和针对复杂情况的复制仓库。
- [dannote](https://github.com/dannote) 通过 [Volt](https://hexdocs.pm/volt/readme.html) 将 Vize 带入 Elixir 社区，该工具链是基于 Vize 构建的 Elixir 原生前端工具链，并在 Volt 采用 Vize 作为基础时报告缺失部分并发送 PR。
- [umbrella22](https://github.com/umbrella22) 通过真实项目验证塑造 Rspack 插件集成，报告本地 CSS 处理，提供 Rspack 1.x 和 2.x 间的兼容性反馈，以及关于保持新本地 CSS 行为可使用而不倒退旧 Rspack 设置的默认指导。
- [n13u](https://x.com/%5Fn13u%5F)及`#frontend_phpcon_do`团队，在用Vize构建基于Nuxt的会议网站时持续报告修复案例，并将验证过程推进到生产环境采用（[report](https://x.com/%5Fn13u%5F/status/2061408599788892230?s=20)， [write-up](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP)）。
- [yamanoku](https://github.com/yamanoku)，提供关于Vize的无障碍反馈，并用于Vue Fes Japan演讲者站点迁移，详见v-tokyo Meetup #25 LT笔记（[write-up](https://scrapbox.io/yamanoku/%E3%81%A8%E3%81%82%E3%82%8B%E3%82%B5%E3%82%A4%E3%83%88%E3%81%8Ckingnize%E3%81%95%E3%82%8C%E3%82%8B%E3%81%BE%E3%81%A7%EF%BD%9ENuxt%E3%81%8B%E3%82%89vuerend_%26_Vize%E3%81%B8)）。
- [sevenc-nanashi](https://github.com/sevenc-nanashi) 用于使用 [VOICEVOX](https://github.com/VOICEVOX/voicevox) 编辑器——一个基于 Electron 的 Vue 应用，拥有 128 个 SFC 的 ~26k 行 Vue 代码——作为提升编译器精度和将生产应用空白转化为具体反馈的实际目标（[report](https://github.com/ubugeeei-prod/vize/discussions/955)）。
- [jvbianchi](https://github.com/jvbianchi) 为导入的泛型插槽类型问题提供了 Vue 和 Nuxt 的最小复现，并为类型检查器和 linter 贡献了修复与回归测试。
- [Q16solver](https://github.com/Q16solver) 将一个 Nuxt monorepo 的 Vue 工具链迁移到 Vize（使用 tsrs 和 content mapper 进行类型检查、库构建以及 Nuxt 应用构建），并把每一处与 `vue-tsc` 的差异整理成精确且附带最小复现的报告，涵盖泛型组件、动态组件、内联回调 props、事件映射和声明输出。
- [naitokosuke](https://github.com/naitokosuke) 报告了几乎覆盖整个工具链的问题——编译器的 SSR 与 Vapor 输出、linter 规则、Nuxt 的 SSR 与生产构建、语言服务器、VS Code 扩展、content mapper 和 Musea——并为 VS Code 扩展、安装指南和开发环境提交了修复。
- [FLPPPPPP](https://github.com/FLPPPPPP) 精确报告了 Windows 上的 `oxlint-vize` 与带类型的 `vize lint`、导入的 `defineProps` / `defineEmits` 类型，以及 Vize 规则与 eslint-plugin-vue 的差异——无障碍角色、插槽名、自定义指令、裸字符串 allowlist，以及没有文件匹配时的 lint 退出码。
- [warflash](https://github.com/warflash) 精确报告了 `defineProps<Props>()` 解析到导入模块里的 `interface Props`，而不是本地的 `type Props`。
- [wattanx](https://github.com/wattanx) 在自己的项目中推进引入 Vize，并报告了遇到的问题：Nuxt SSR 中未应用样式的闪烁、Vite 7 支持、Nuxt 路由类型，以及测试中的组件实例类型。
- [miyaoka](https://github.com/miyaoka) 在自己的项目中推进引入 Vize，并就类型检查与 content mapper（Options API 组件、运行时 props、pnpm 工作区导入、嵌套 `v-if` 中的类型收窄）以及 linter 规则提交了精确的报告。
- [Hal](https://github.com/Hal-Spidernight) 在生产环境的 Nuxt 应用上试用 Vize，并报告了 `vize check`、content mapper、`vize fmt`、linter 规则和 `nuxt generate` 中的不足。
- [naokihaba](https://github.com/naokihaba) 在自己的项目中推进引入 Vize，并报告了发现的问题，包括从 `#imports` 导入的 `useTemplateRef` 被推断为 `{}`。
- [nglmercer](https://github.com/nglmercer) 持续为整个工具链贡献代码，已有 40 多个 PR 合并，涵盖类型检查器、JSX 与 TSRX、linter、Vite 与 Nuxt 集成以及 CI，并就 content mapper 和 `oxlint-vize` 提交了精确的报告。

也感谢所有在社区中提及、分享、测试或推广Vize的人，以及
对所有与这项工作相关的人。这些信号让我们更容易看到工具链的位置
有用、哪里坏了，以及它下一步该成为什么。

Vize 是 ubugeeei 个人项目，采用 MIT 许可证授权并作为
非商业开放信息局（OSS）努力。它不属于任何特定公司，旨在保持开放，且
而不是以收购为目标来建设。
