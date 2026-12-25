<!-- Release a template element's event listener when its Vue scope stops. -->
<script setup lang="ts">
import { ref, useTemplateRef } from "vue";

import { useEventListener } from "./use-event-listener.ts";

const button = useTemplateRef<HTMLButtonElement>("button");
const count = ref(0);
useEventListener(button, "click", () => count.value++);

defineOptions({ inheritAttrs: false });
</script>

<template>
  <button v-bind="$attrs" ref="button" type="button">Activated {{ count }} times</button>
</template>
