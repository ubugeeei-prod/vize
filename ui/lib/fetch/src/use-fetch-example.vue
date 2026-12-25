<!-- Decode a real Web response and expose explicit request state. -->
<script setup lang="ts">
import { useFetch } from "./use-fetch.ts";

const { data, status, execute } = useFetch((signal) =>
  fetch("data:text/plain,Loaded", { signal }).then((response) => response.text()),
);
function load(): void {
  void execute().catch(() => {
    // This example exposes failure through its status output.
  });
}
defineOptions({ inheritAttrs: false });
</script>

<template>
  <section v-bind="$attrs" class="request">
    <button type="button" :disabled="status === 'pending'" @click="load">Load message</button>
    <output aria-label="Request result">{{ data ?? status }}</output>
  </section>
</template>

<style scoped>
.request {
  /* Arrange the request control and result. */
  & > output {
    /* Style the response. */
  }
}
</style>
