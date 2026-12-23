---
title: Template Rule Options
---

# Template Rule Options

These options use the names and defaults of
[eslint-plugin-vue](https://eslint.vuejs.org/rules/). Options alone do not enable a rule. A later
matching entry replaces the rule's full option object, and `{}` selects the defaults again. Unknown
fields and values of the wrong type are rejected.

## `vue/attribute-order`

The options of eslint-plugin-vue's `vue/attributes-order`, with the same defaults.

- `order` lists positions. Each entry is a group, or an array of groups that share a position.
  The groups are `DEFINITION`, `LIST_RENDERING`, `CONDITIONALS`, `RENDER_MODIFIERS`, `GLOBAL`,
  `UNIQUE`, `SLOT`, `TWO_WAY_BINDING`, `OTHER_DIRECTIVES`, `ATTR_DYNAMIC`, `ATTR_STATIC`,
  `ATTR_SHORTHAND_BOOL`, `EVENTS` and `CONTENT`; `OTHER_ATTR` stands for the three `ATTR_*`
  groups and cannot be combined with them. Groups left out are not checked. The default is the
  style guide order, with `UNIQUE` and `SLOT` sharing a position and `OTHER_ATTR` after
  `OTHER_DIRECTIVES`.
- `alphabetical: true` sorts attributes that share a position by name. A binding such as `:title`
  sorts by its argument, other directives as `v-on:click.stop`, and a static attribute goes before
  a binding of the same name.
- `sortLineLength: true` sorts attributes that share a position by their length first, then by
  name when `alphabetical` is on.
- `ignoreVBindObject: true` never checks `v-bind="object"`. Without it, an object spread next to
  another attribute is skipped, because moving it would change which value wins.

`slot-scope`, and `scope` on a `<template>`, are directives here, as in Vue's template parser.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/attribute-order": "error" },
    ruleOptions: { "vue/attribute-order": { alphabetical: true } },
  },
});
```

Bad with this config:

```vue
<template>
  <input :value="value" :disabled="disabled" @input="update" />
</template>
```

Good with this config:

```vue
<template>
  <input :disabled="disabled" :value="value" @input="update" />
</template>
```

## `vue/no-child-content`

`additionalDirectives` defaults to an empty list, so only `v-html` and `v-text` are checked. Each
entry names another directive that overwrites the element's content, without the `v-` prefix.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/no-child-content": "error" },
    ruleOptions: { "vue/no-child-content": { additionalDirectives: ["safe-html"] } },
  },
});
```

Bad with this config:

```vue
<template>
  <p v-safe-html="article.body">Loading</p>
</template>
```

Good with this config:

```vue
<template>
  <p v-safe-html="article.body" />
</template>
```

## `vue/no-duplicate-attributes`

`allowCoexistClass` and `allowCoexistStyle` both default to `true`, so `class` may sit next to
`:class` and `style` next to `:style`. Set one to `false` to report the second spelling as a
duplicate. Two static `class` attributes are always duplicates.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/no-duplicate-attributes": "error" },
    ruleOptions: { "vue/no-duplicate-attributes": { allowCoexistClass: false } },
  },
});
```

Bad with this config:

```vue
<template>
  <div class="card" :class="{ active }" />
</template>
```

Good with this config:

```vue
<template>
  <div :class="['card', { active }]" />
</template>
```

## `vue/no-multiple-template-root`

`disallowComments` defaults to `false`. With `true`, a comment placed directly in the template
root, outside every root element, is reported too. Comments inside the root element stay allowed.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/no-multiple-template-root": "error" },
    ruleOptions: { "vue/no-multiple-template-root": { disallowComments: true } },
  },
});
```

Bad with this config:

```vue
<template>
  <!-- The card -->
  <div class="card" />
</template>
```

Good with this config:

```vue
<template>
  <div class="card">
    <!-- The card -->
  </div>
</template>
```

## `vue/no-lone-template`

`ignoreAccessible` defaults to `false`. With `true`, a nested `<template>` that has an `id` or a
`ref`, static or bound with a static argument, is not reported, because code can reach it.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/no-lone-template": "warn" },
    ruleOptions: { "vue/no-lone-template": { ignoreAccessible: true } },
  },
});
```

Bad with this config:

```vue
<template>
  <div>
    <template><span>Row</span></template>
  </div>
</template>
```

Good with this config:

```vue
<template>
  <div>
    <template ref="row"><span>Row</span></template>
  </div>
</template>
```

## `vue/no-static-inline-styles`

`allowBinding` defaults to `false`, which reports static values inside a `:style` binding as well
as the static `style` attribute. With `true`, only the `style` attribute is reported.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/no-static-inline-styles": "warn" },
    ruleOptions: { "vue/no-static-inline-styles": { allowBinding: true } },
  },
});
```

Bad with this config:

```vue
<template>
  <div style="color: red" />
</template>
```

Good with this config:

```vue
<template>
  <div :style="{ color: 'red' }" />
</template>
```

## `vue/no-unused-components`

`ignoreWhenBindingPresent` defaults to `true`: a template that binds `is` to anything but a string
literal, such as `<component :is="current">`, can render any registered component, so the file
reports nothing. With `false`, registrations are checked as if the binding were absent. A template
that HTML recovery could not parse is still treated as possibly using every registration.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/no-unused-components": "warn" },
    ruleOptions: { "vue/no-unused-components": { ignoreWhenBindingPresent: false } },
  },
});
```

Bad with this config:

```vue
<script>
import Card from "./Card.vue";
import Panel from "./Panel.vue";

export default { components: { Card, Panel }, data: () => ({ current: "Card" }) };
</script>

<template>
  <component :is="current" />
</template>
```

Good with this config:

```vue
<script>
import Card from "./Card.vue";

export default { components: { Card } };
</script>

<template>
  <Card />
</template>
```

## `vue/no-unused-vars`

`ignorePattern` has no default, so, as upstream, an alias such as `_item` is reported when it is
unused. An unused `v-for` or slot alias whose name matches the regular expression is not reported.
The pattern uses Rust regex syntax, which is Unicode-aware like the `u` flag upstream applies. An
empty pattern ignores nothing, and a pattern that does not compile ignores nothing.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/no-unused-vars": "warn" },
    ruleOptions: { "vue/no-unused-vars": { ignorePattern: "^_" } },
  },
});
```

Bad with this config:

```vue
<template>
  <li v-for="(item, index) in items" :key="item.id">{{ item.name }}</li>
</template>
```

Good with this config:

```vue
<template>
  <li v-for="(item, _index) in items" :key="item.id">{{ item.name }}</li>
</template>
```

## `vue/no-v-html`

`ignorePattern` has no default. A `v-html` whose expression matches the regular expression is not
reported. An identifier is matched by its name; any other expression by its source text without
enclosing parentheses. The pattern uses Rust regex syntax, which is Unicode-aware like the `u` flag
upstream applies. An empty pattern ignores nothing, and a pattern that does not compile ignores
nothing. The pattern applies to `v-html` only; bound `innerHTML` and `outerHTML` are still reported.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/no-v-html": "warn" },
    ruleOptions: { "vue/no-v-html": { ignorePattern: "^sanitized" } },
  },
});
```

Bad with this config:

```vue
<template>
  <div v-html="article.body" />
</template>
```

Good with this config:

```vue
<template>
  <div v-html="sanitizedBody" />
</template>
```

## Tailwind CSS (`linter.tailwind`)

The `ecosystem/tailwind-*` rules read every class list in a template: `class`, the strings,
template literals, object keys and array items of `:class`, and the string arguments of class
helper calls in any `v-bind` expression. `linter.tailwind` holds the settings they share.

| Setting | Default | Meaning |
| --- | --- | --- |
| `entry` | none | The Tailwind v4 CSS entry, the file that has `@import "tailwindcss"`. A relative path is found from the linted file's directory upwards. A map from file globs to entries gives each app of a monorepo its own entry; the first matching glob wins. |
| `callees` | `cc`, `clb`, `clsx`, `cn`, `cnb`, `ctl`, `cva`, `cx`, `dcnb`, `objstr`, `tv`, `twJoin`, `twMerge` | Helper functions whose arguments are class lists. A list replaces the built-in names. |

The unknown, conflicting, deprecated, canonical and class-order rules ask Tailwind's own design
system for the entry, through the project's `tailwindcss` and `@tailwindcss/node` (installed with
`@tailwindcss/vite`, `@tailwindcss/postcss` or `@tailwindcss/cli`). Theme values, `@utility`,
`@custom-variant` and plugins all count, and the class order is the one prettier-plugin-tailwindcss
and oxfmt use. Vize starts Node.js once for the run (`VIZE_NODE` overrides the `node` on `PATH`),
loads each entry once, and asks about each class once. Canonical spellings need Tailwind 4.1.15 or
later; Tailwind builds their tables once per entry, which takes about two seconds. Without `entry`
these rules check nothing. When Tailwind cannot be loaded (a missing entry file, Tailwind not
installed, or Tailwind v3), the first affected file shows one notice and these rules skip their
checks. The whitespace, duplicate and line-wrapping rules need no Tailwind and keep running.

`ecosystem/tailwind-enforce-consistent-line-wrapping` takes `{ printWidth?: number;
classesPerLine?: number }`. `printWidth` defaults to the formatter's `printWidth`, so `vize fmt`
output passes, and there is no class limit by default. Like the design-system rules, it checks only
files that have an `entry`; it does not load the entry. It wraps static `class` values only, and
suits projects whose formatter leaves class values alone.

`ecosystem/tailwind-no-unknown-classes` also takes `{ ignore: string[] }`: regular expressions for
classes that other CSS defines. Classes the component's own `<style>` blocks select, and the
`group` and `peer` markers, are never reported.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: {
      "ecosystem/tailwind-no-unknown-classes": "warn",
      "ecosystem/tailwind-no-conflicting-classes": "warn",
    },
    tailwind: {
      entry: { "apps/web/**": "apps/web/src/app.css", "apps/admin/**": "apps/admin/src/main.css" },
      callees: ["cn", "cva"],
    },
    ruleOptions: {
      "ecosystem/tailwind-no-unknown-classes": { ignore: ["^js-"] },
    },
  },
});
```

With Oxlint, put the same object under `settings.vize.tailwind`.

## `vue/require-toggle-inside-transition`

`additionalDirectives` defaults to an empty list. Each entry names another directive, without the
`v-` prefix, that shows and hides the element inside `<Transition>`, as `v-if` and `v-show` do.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    rules: { "vue/require-toggle-inside-transition": "error" },
    ruleOptions: { "vue/require-toggle-inside-transition": { additionalDirectives: ["dialog"] } },
  },
});
```

Bad with this config:

```vue
<template>
  <Transition><div>Saved</div></Transition>
</template>
```

Good with this config:

```vue
<template>
  <Transition><div v-dialog="open">Saved</div></Transition>
</template>
```
