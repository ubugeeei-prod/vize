---
title: "vue/no-bare-strings-in-template"
description: "Disallow raw human-readable text in the template that should be internationalized."
---

# `vue/no-bare-strings-in-template`

Disallow raw human-readable text in the template that should be internationalized.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | [Rule options](../options.md) |

Applies to: Vue SFC templates and blocks, with script context where the rule requires it.

The allowlist replaces eslint-plugin-vue's punctuation defaults when present. Entries are literal substrings or `/pattern/flags` values using Rust regex syntax and are removed before the remaining text is checked; patterns that do not compile remain literals. Omit allowlist to retain the defaults; [] clears them. Options do not enable the rule. As in eslint-plugin-vue, attributes maps an element name or `/pattern/flags` to the static attributes checked on it (a kebab-case element also reads its PascalCase entry), and directives lists the `v-` directives whose string literal is checked; each replaces its default when present.

## Bad

Visible text embeds an untranslated string directly in the template.

```vue annotate="remove:2"
<template>
<p>Translate me</p>
</template>
```

## Good

The keyboard label comes from `$t` instead of a bare template string.

```vue annotate="add:2"
<template>
<kbd>{{ $t("keyboard.forward") }}</kbd>
</template>
```

## Configuration (Vite+)

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    "preset": "incremental",
    "rules": {
      "vue/no-bare-strings-in-template": "warn"
    },
    "ruleOptions": {
      "vue/no-bare-strings-in-template": {
        "allowlist": [
          "/^[DRWXYmvx]$/u"
        ]
      }
    }
  },
});
```

Then run `vp run lint`.

## Related

- [Vue rules](../vue.md)
- [Rule options](../options.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/vue/no_bare_strings_in_template.rs)
