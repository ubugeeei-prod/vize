<!-- Own typed navigation, route data, links, and history in one local example. -->
<script setup lang="ts">
import { onScopeDispose } from "vue";

import { defineRoute } from "./define-route.ts";
import { createRouter } from "./create-router.ts";
import { createMemoryHistory } from "./create-memory-history.ts";
import RouterLink from "./router-link.vue";
import RouterView from "./router-view.vue";

const router = createRouter(
  {
    home: defineRoute("/"),
    person: defineRoute("/people/:name", {
      load: async ({ params }) => ({ greeting: `Hello, ${params.name}` }),
    }),
  },
  { history: createMemoryHistory() },
);
function back(): void {
  router.go(-1);
}
void router.start();
onScopeDispose(router.dispose);
defineOptions({ inheritAttrs: false });
</script>

<template>
  <section v-bind="$attrs" class="router-example">
    <nav aria-label="Example pages">
      <RouterLink :router :to="{ name: 'home' }" exact>Home</RouterLink>
      <RouterLink :router :to="{ name: 'person', params: { name: 'Ada' } }">Ada</RouterLink>
      <button type="button" @click="back">Back</button>
    </nav>
    <RouterView :router>
      <template #default="{ route }">
        <output aria-label="Current page">{{
          route.name === "person" ? route.data.greeting : "Home"
        }}</output>
      </template>
    </RouterView>
  </section>
</template>

<style scoped>
.router-example {
  /* Arrange local navigation and the loaded page. */
  & > nav {
    /* Space the controls while preserving visible keyboard focus. */
  }
  & > output {
    /* Style loaded route data. */
  }
}
</style>
