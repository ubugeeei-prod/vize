# Button

A native button whose implementation and styles belong to your application.
It defaults to `type="button"`, forwards native attributes through an explicit `v-bind="$attrs"`,
and emits native activation once.
`disabled` prevents activation; `loading` also sets `aria-busy` and `data-loading`.
Keep an accessible name in the default slot or supply `aria-label`.

This package is experimental. The source registry can be built from this checkout;
the modular package has not yet been published.

```sh
# In the Vize checkout, after installing workspace development dependencies:
pnpm --dir npm/lib/button build

# In your application, using the CLI built from this checkout:
vize lib --registry /path/to/vize/npm/lib/button pull button --dry-run
vize lib --registry /path/to/vize/npm/lib/button pull button --with-examples
```

```vue
<script setup lang="ts">
import Button from "./components/button/button.vue";
</script>

<template>
  <Button type="submit">Save changes</Button>
</template>
```

Edit `button.vue` directly, including its DOM, props, behavior, and nested style selectors.
The initial stylesheet adds no theme. Preserve a visible focus indicator when styling it.
The component uses the browser's native keyboard, form, and disabled behavior.
Loading does not include an icon or a second dependency.

Commit the source and `vize-lib.lock.json`. The application imports its local file and Vue;
it does not need this distribution package at runtime.
Use the same registry with `vize lib diff button` and `vize lib update button`.
Updates preserve local edits when upstream has not changed that file and refuse overlapping changes.
Automatic merging of overlapping source edits is not implemented yet.

Run `pnpm --dir npm/lib/button exec playwright install chromium` once, then
`pnpm --dir npm/lib/button test`. Tests import the SFC directly in Vitest Browser Mode;
Playwright drives Chromium for pointer, keyboard, focus, form, and attribute behavior.

The adjacent `.art.vue` gallery variant and Browser Mode use the same `.play.ts` scenario.
Edit that play when changing the example's behavior.
