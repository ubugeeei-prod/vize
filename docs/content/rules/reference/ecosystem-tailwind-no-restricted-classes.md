---
title: "ecosystem/tailwind-no-restricted-classes"
description: "Disallow project-restricted class names and patterns in Vue templates."
---

# `ecosystem/tailwind-no-restricted-classes`

Reserve class names for your project's design system. The rule checks complete static class tokens in attributes, `:class` strings, arrays, object keys, branches and configured class helper calls. It needs no Tailwind installation or CSS entry.

| Default severity | Presets | Automatic fix | Options |
| --- | --- | --- | --- |
| `warning` | None | No | `restrict` |

Enable the rule explicitly and list exact names or regular expressions. A pattern can include a project-specific message. Patterns use Rust regular-expression syntax; anchor them with `^` and `$` to match an exact token. The first matching entry reports each occurrence once. An invalid pattern produces a diagnostic.

```ts
export default {
  vue: {
    linter: {
      preset: "incremental",
      rules: { "ecosystem/tailwind-no-restricted-classes": "error" },
      ruleOptions: {
        "ecosystem/tailwind-no-restricted-classes": {
          restrict: [
            "p-2",
            { pattern: "^text-red-500$", message: "Use a semantic color." },
          ],
        },
      },
    },
  },
};
```

With that configuration, both occurrences below are reported. `text-current` remains allowed.

```vue
<template>
  <div class="text-red-500" />
  <div :class="active ? 'text-red-500' : 'text-current'" />
</template>
```

The rule reports complete authored tokens. It skips pieces joined to interpolations and escaped spellings whose source differs from their value. It makes no automatic replacement. `linter.tailwind.callees` can override the built-in helper names.

## Related

- [Ecosystem and Nuxt rules](../ecosystem.md)
- [All rules](../all.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/rules/ecosystem/tailwind/no_restricted_classes.rs)
