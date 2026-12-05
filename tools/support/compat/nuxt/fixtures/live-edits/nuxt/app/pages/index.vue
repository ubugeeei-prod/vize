<script setup lang="ts">
const { public: config } = useRuntimeConfig();
definePageMeta({ liveLabel: "meta-one" });
const route = useRoute();
</script>

<template>
  <main>
    <p id="page-meta">{{ route.meta.liveLabel }}</p>
    <h1 id="release">{{ config.release }}</h1>
    <p id="whitespace">
      <b>a</b>
      <i>b</i>
    </p>
    <LiveLeaf label="leaf" />
    <PluginOrder />
  </main>
</template>
