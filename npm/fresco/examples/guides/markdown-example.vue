<script setup lang="ts">
import { Markdown } from "@vizejs/fresco";

const source = `# Build status

- [x] Typecheck
- [ ] Publish

Read the [release policy](https://example.test/releases).`;
</script>

<template>
  <Markdown :source heading-fg="cyan" link-fg="blue" />
</template>
