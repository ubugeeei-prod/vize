<!-- Render inferred loader data while keeping navigation owned by the example. -->
<script setup lang="ts">
import { onScopeDispose } from "vue";

import { defineRoute } from "./define-route.ts";
import { createRouter } from "./create-router.ts";
import { createMemoryHistory } from "./create-memory-history.ts";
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
function visit(): void {
  void router.navigate({ name: "person", params: { name: "Ada" } });
}
function home(): void {
  void router.navigate({ name: "home" });
}
void router.start();
onScopeDispose(router.dispose);
defineOptions({ inheritAttrs: false });
</script>

<template>
  <section v-bind="$attrs" class="router-view-example">
    <button type="button" @click="visit">Visit Ada</button>
    <button type="button" @click="home">Go home</button>
    <RouterView :router>
      <template #default="{ route }">
        <output aria-label="Loaded page">{{
          route.name === "person" ? route.data.greeting : "Home"
        }}</output>
      </template>
    </RouterView>
  </section>
</template>

<style scoped>
.router-view-example {
  /* Arrange navigation controls and the loaded page. */
  & > output {
    /* Style rendered loader data. */
  }
}
</style>
