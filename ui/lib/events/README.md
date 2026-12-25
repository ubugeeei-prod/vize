# Events

Subscribe to native event targets with a lifetime controlled by Vue's effect scope.
The package has one independent source entry, `use-event-listener`, with no import-time side effects.
It reads no browser globals and also works with a runtime's standard `EventTarget`.

This package is experimental. The source registry can be built from this checkout;
the modular package has not yet been published.

```sh
pnpm --dir npm/lib/events build

# In your application, using the CLI built from this checkout:
vize lib --registry /path/to/vize/npm/lib/events pull events/use-event-listener --dry-run
vize lib --registry /path/to/vize/npm/lib/events pull events/use-event-listener --with-examples
```

```vue
<script setup lang="ts">
import { ref, useTemplateRef } from "vue";
import { useEventListener } from "./composables/events/use-event-listener.ts";

const button = useTemplateRef<HTMLButtonElement>("button");
const count = ref(0);
useEventListener(button, "click", (event) => {
  // `event` is inferred as MouseEvent.
  count.value += event.shiftKey ? 10 : 1;
});
</script>

<template>
  <button ref="button" type="button">Activated {{ count }} times</button>
</template>
```

The listener attaches immediately when a target exists. Changing a reactive target or options
replaces the listener after Vue updates the DOM. Null targets defer listening and are safe
during server rendering. Native `once`, `passive`, `capture`, and `signal` options are supported.

A Vue scope releases the subscription automatically. Outside a scope, call the returned stop
function; repeated calls are safe. A consumed `once` listener stays consumed until its target
or options change. Unknown event names infer `Event`; validate custom payloads before using them.

Edit the copied source directly and commit it with `vize-lib.lock.json`.
The application imports the local file and Vue. It has no runtime dependency on the distribution.
Use `vize lib diff events/use-event-listener` and `vize lib update events/use-event-listener`
with the same registry. Overlapping local and upstream changes are reported before writing.

Run `pnpm --dir npm/lib/events exec playwright install chromium` once, then
`pnpm --dir npm/lib/events test`. Vitest Browser Mode checks native event behavior,
reactive targets and options, template refs, and component disposal in Chromium.

The adjacent `.art.vue` gallery variant and Browser Mode use the same `.play.ts` scenario.
Edit that play when changing the example's behavior.
