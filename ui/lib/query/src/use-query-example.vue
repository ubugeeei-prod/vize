<!-- Share a typed request and explicitly refresh its local cache. -->
<script setup lang="ts">
import { onScopeDispose } from "vue";

import { defineQuery } from "./define-query.ts";
import { createQueryClient } from "./create-query-client.ts";
import { useQuery } from "./use-query.ts";

const client = createQueryClient();
let count = 0;
const query = defineQuery({
  key: ["message"],
  load: async () => `Revision ${++count}`,
  staleTime: Infinity,
});
const { data, refetch } = useQuery(client, query);
function refresh(): void {
  void refetch().catch(() => {
    // A failed refresh remains in query state.
  });
}
onScopeDispose(() => client.dispose());
defineOptions({ inheritAttrs: false });
</script>

<template>
  <section v-bind="$attrs" class="query">
    <button type="button" @click="refresh">Refresh message</button>
    <output aria-label="Cached message">{{ data ?? "Loading" }}</output>
  </section>
</template>

<style scoped>
.query {
  /* Arrange the refresh control and cache output. */
  & > output {
    /* Style the cached response. */
  }
}
</style>
