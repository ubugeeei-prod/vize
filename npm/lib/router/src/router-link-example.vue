<!-- Navigate through local typed routes with native keyboard-accessible links. -->
<script setup lang="ts">
import { onScopeDispose } from "vue";

import { defineRoute } from "./define-route.ts";
import { createRouter } from "./create-router.ts";
import { createMemoryHistory } from "./create-memory-history.ts";
import RouterLink from "./router-link.vue";

const router = createRouter(
  {
    home: defineRoute("/"),
    person: defineRoute("/people/:name", { load: async ({ params }) => `Hello, ${params.name}` }),
  },
  { history: createMemoryHistory() },
);
void router.start();
onScopeDispose(router.dispose);
defineOptions({ inheritAttrs: false });
</script>

<template>
  <section v-bind="$attrs" class="router-example">
    <nav aria-label="Example pages">
      <RouterLink :router :to="{ name: 'home' }" exact>Home</RouterLink>
      <RouterLink :router :to="{ name: 'person', params: { name: 'Ada' } }">Ada</RouterLink>
    </nav>
    <output aria-label="Current page">{{ router.state.value.current?.data ?? "Home" }}</output>
  </section>
</template>

<style scoped>
.router-example {
  /* Arrange the local navigation and page output. */
  & > nav {
    /* Space the links while preserving their focus indicators. */
  }
  & > output {
    /* Style the current loaded page. */
  }
}
</style>
