---
title: "parser/script"
description: "Understand and repair script syntax errors reported by the linter."
---

# `parser/script`

The linter reports this error when a script has a syntax error.
It is an operational diagnostic outside the preset rule catalogue. There is no automatic fix.

## When it is reported

There is one error for each broken script, at the position the parser reports.
In a Vue SFC, the location points into the original `.vue` file. JavaScript and TypeScript modules
are covered too. The error does not depend on which rules are enabled.

When the parser cannot read on, script rules cannot check that script, and the linter does not know
what it declares. Findings that would only follow from that, such as "variable is not defined" in
the template, are left out. Rules that do not need the script still run.

A `src` import and a block with another `lang`, such as `lang="coffee"`, are not reported.
Neither is a Flow file, nor a CommonJS module that returns at its top level. JavaScript with type
annotations counts as Flow even without a `@flow` comment, so its syntax is not checked.

## Bad

The initializer is missing.

```vue
<script setup lang="ts">
const count: number = ;
</script>

<template>
  <p>{{ count }}</p>
</template>
```

## Good

```vue
<script setup lang="ts">
const count: number = 1;
</script>

<template>
  <p>{{ count }}</p>
</template>
```

## How to repair it

Read the message at the reported location, repair the syntax, and run lint again. The next run can
report findings that the linter could not see before.

## Related

- [Native lint execution settings](../../guide/lint-execution.md)
- [`parser/sfc`](./parser-sfc.md)
- [`parser/template`](./parser-template.md)
- [Source code](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize_patina/src/linter/engine/parse_diagnostics/script.rs)
