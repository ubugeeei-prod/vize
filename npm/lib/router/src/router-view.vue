<!-- Render the current loaded route with explicit attributes and overridable loading and error slots. -->
<script setup lang="ts" generic="Routes extends RouteMap">
import { computed } from "vue";

import type { LoadedRoute, RouteMap, RouteMatch } from "./define-route.ts";
import type { Router } from "./create-router.ts";

interface RouterViewProps {
  /** Router whose loaded component and data this view displays. */
  router: Router<Routes>;
}

const { router } = defineProps<RouterViewProps>();
defineSlots<{
  /** Override route rendering while retaining its inferred parameters and loaded data. */
  default?(props: { route: LoadedRoute<Routes> }): unknown;
  /** Failure feedback. The last successful component remains available through the default slot. */
  error?(props: { error: unknown; route: LoadedRoute<Routes> | undefined }): unknown;
  /** Initial loading feedback, before the first route has successfully loaded. */
  pending?(props: { route: RouteMatch<Routes> | undefined }): unknown;
}>();
defineOptions({ name: "RouterView", inheritAttrs: false });

const current = computed(() => router.state.value.current);
const component = computed(() => current.value?.route.component);
</script>

<template>
  <slot
    v-if="router.state.value.status === 'error'"
    name="error"
    :error="router.state.value.error"
    :route="current"
  >
    <slot v-if="current" :route="current">
      <component :is="component" v-if="component" v-bind="$attrs" :route="current" />
    </slot>
  </slot>
  <slot v-else-if="current" :route="current">
    <component :is="component" v-if="component" v-bind="$attrs" :route="current" />
  </slot>
  <slot v-else name="pending" :route="router.state.value.pending" />
</template>
