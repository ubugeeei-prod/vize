---
title: "生态系统与 Nuxt 规则"
description: "面向 Nuxt、Vue Router、Pinia、Vue I18n、Vue Test Utils 和 Void Vue 项目的检查。"
---

# 生态系统与 Nuxt 规则

面向 Nuxt、Vue Router、Pinia、Vue I18n、Vue Test Utils 和 Void Vue 项目的检查。

每个规则页面都有会触发诊断的示例、不会触发的示例，以及启用该规则的配置。

## 更严格的预设 (13)

只在 `opinionated`、`nuxt` 或 `ecosystem` 中。具体是哪些见“预设”列。

| 规则 | 检查内容 | 预设 | 自动修复 |
| --- | --- | --- | --- |
| <span id="ecosystem-nuxt-prefer-nuxt-link"></span>[`ecosystem/nuxt-prefer-nuxt-link`](./reference/ecosystem-nuxt-prefer-nuxt-link.md) | 应用内部链接优先使用 NuxtLink。 | `nuxt` |  |
| <span id="ecosystem-pinia-prefer-store-to-refs"></span>[`ecosystem/pinia-prefer-store-to-refs`](./reference/ecosystem-pinia-prefer-store-to-refs.md) | 解构 Pinia store 时优先使用 storeToRefs()。 | `ecosystem` |  |
| <span id="ecosystem-router-link-require-to"></span>[`ecosystem/router-link-require-to`](./reference/ecosystem-router-link-require-to.md) | 要求 RouterLink 和 NuxtLink 组件具有 `to` 目标。 | `ecosystem` |  |
| <span id="ecosystem-void-link-require-href"></span>[`ecosystem/void-link-require-href`](./reference/ecosystem-void-link-require-href.md) | 要求 Void Vue Link 组件具有 `href`。 | `ecosystem` |  |
| <span id="ecosystem-void-link-valid-method"></span>[`ecosystem/void-link-valid-method`](./reference/ecosystem-void-link-valid-method.md) | 验证 Void Vue Link 的静态 method prop。 | `ecosystem` |  |
| <span id="ecosystem-vue-i18n-no-missing-key"></span>[`ecosystem/vue-i18n-no-missing-key`](./reference/ecosystem-vue-i18n-no-missing-key.md) | 报告本地 SFC 消息中不存在的静态 vue-i18n 键。 | `ecosystem` |  |
| <span id="ecosystem-vue-router-prefer-named-link"></span>[`ecosystem/vue-router-prefer-named-link`](./reference/ecosystem-vue-router-prefer-named-link.md) | RouterLink 优先使用具名路由对象，而不是静态路径字符串。 | `ecosystem` |  |
| <span id="ecosystem-vue-router-prefer-named-push"></span>[`ecosystem/vue-router-prefer-named-push`](./reference/ecosystem-vue-router-prefer-named-push.md) | Vue Router 编程式导航优先使用具名路由对象。 | `ecosystem` |  |
| <span id="ecosystem-vue-test-utils-no-html-snapshot"></span>[`ecosystem/vue-test-utils-no-html-snapshot`](./reference/ecosystem-vue-test-utils-no-html-snapshot.md) | 避免在 Vue Test Utils 测试中对 wrapper.html() 生成快照。 | `ecosystem` |  |
| <span id="nuxt-no-nuxt-config-test-key"></span>[`nuxt/no-nuxt-config-test-key`](./reference/nuxt-no-nuxt-config-test-key.md) | 禁止在 Nuxt 配置中设置 `test` 键。 | `nuxt` |  |
| <span id="nuxt-no-page-meta-runtime-values"></span>[`nuxt/no-page-meta-runtime-values`](./reference/nuxt-no-page-meta-runtime-values.md) | 禁止在 `definePageMeta` 的立即求值层使用运行时上下文值；该层在构建时被提取到独立代码块，并在组件 setup 之前运行。 | `nuxt` |  |
| <span id="nuxt-nuxt-config-keys-order"></span>[`nuxt/nuxt-config-keys-order`](./reference/nuxt-nuxt-config-keys-order.md) | 优先使用推荐的 Nuxt 配置属性顺序。 | `nuxt` | ✓ |
| <span id="nuxt-prefer-import-meta"></span>[`nuxt/prefer-import-meta`](./reference/nuxt-prefer-import-meta.md) | 优先使用 `import.meta.*`，而不是 `process.*`。 | `nuxt` | ✓ |

## 按需启用 (9)

不属于任何预设。在传给 `withVue` 的 `linter.rules` 中按名称启用。

| 规则 | 检查内容 | 自动修复 |
| --- | --- | --- |
| <span id="ecosystem-tailwind-enforce-canonical-classes"></span>[`ecosystem/tailwind-enforce-canonical-classes`](./reference/ecosystem-tailwind-enforce-canonical-classes.md) | 要求使用 Tailwind CSS 的规范写法书写类。 | ✓ |
| <span id="ecosystem-tailwind-enforce-consistent-class-order"></span>[`ecosystem/tailwind-enforce-consistent-class-order`](./reference/ecosystem-tailwind-enforce-consistent-class-order.md) | 要求按 Tailwind CSS 自身的顺序排列类。 | ✓ |
| <span id="ecosystem-tailwind-enforce-consistent-line-wrapping"></span>[`ecosystem/tailwind-enforce-consistent-line-wrapping`](./reference/ecosystem-tailwind-enforce-consistent-line-wrapping.md) | 要求以一致的方式换行较长的 Tailwind CSS 类列表。 | ✓ |
| <span id="ecosystem-tailwind-no-conflicting-classes"></span>[`ecosystem/tailwind-no-conflicting-classes`](./reference/ecosystem-tailwind-no-conflicting-classes.md) | 禁止在同一类列表中出现相互覆盖的 Tailwind CSS 类。 |  |
| <span id="ecosystem-tailwind-no-deprecated-classes"></span>[`ecosystem/tailwind-no-deprecated-classes`](./reference/ecosystem-tailwind-no-deprecated-classes.md) | 禁止使用 Tailwind v4 已替换的 Tailwind CSS 类名。 | ✓ |
| <span id="ecosystem-tailwind-no-duplicate-classes"></span>[`ecosystem/tailwind-no-duplicate-classes`](./reference/ecosystem-tailwind-no-duplicate-classes.md) | 禁止 Tailwind CSS 类列表中出现重复的类。 | ✓ |
| <span id="ecosystem-tailwind-no-restricted-classes"></span>[`ecosystem/tailwind-no-restricted-classes`](./reference/ecosystem-tailwind-no-restricted-classes.md) | 禁止使用与配置模式匹配的 Tailwind CSS 类。 |  |
| <span id="ecosystem-tailwind-no-unknown-classes"></span>[`ecosystem/tailwind-no-unknown-classes`](./reference/ecosystem-tailwind-no-unknown-classes.md) | 禁止使用 Tailwind CSS 不会生成的类。 |  |
| <span id="ecosystem-tailwind-no-unnecessary-whitespace"></span>[`ecosystem/tailwind-no-unnecessary-whitespace`](./reference/ecosystem-tailwind-no-unnecessary-whitespace.md) | 禁止 Tailwind CSS 类列表中出现多余的空白。 | ✓ |

[规则概览](../rules/index.md) · [规则选项](/rules/options.md) · [从 ESLint 迁移](/rules/migration.md)
