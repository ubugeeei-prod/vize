# @vizejs/composable

Composables for Vue. Each one stops its listeners, timers and requests when the
component that uses it goes away.

> [!CAUTION]
> **Please do not use this in an application yet.** The composables are early
> drafts. Names, options and return values change without notice, in any release.
> The Vize v1 stability promise does not cover it.

For an application today, please use [VueUse](https://vueuse.org/).

## What it looks like

Every composable has its own entry, so a page loads only the ones it uses:

```vue
<script setup lang="ts">
import { useTemplateRef } from "vue";
import { useElementBounding } from "@vizejs/composable/element-bounding";

const panel = useTemplateRef<HTMLElement>("panel");
const { width, height } = useElementBounding(panel);
</script>

<template>
  <section ref="panel">{{ Math.round(width) }} × {{ Math.round(height) }}</section>
</template>
```

The [`examples/`](https://github.com/ubugeeei-prod/vize/tree/main/compose/core/examples)
folder has one `.vue` file for each composable that works with the page.

## Good to know

- Vue 3.5 or later is required.
- Importing an entry touches no browser API, so it is safe in server rendering.
