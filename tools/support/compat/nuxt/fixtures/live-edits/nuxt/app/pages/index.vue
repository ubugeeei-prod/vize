<script setup lang="ts">
const { public: config } = useRuntimeConfig();
</script>

<template>
  <main>
    <h1 id="release">{{ config.release }}</h1>
    <p id="whitespace">
      <b>a</b>
      <i>b</i>
    </p>
    <LiveLeaf label="leaf" />
    <PluginOrder />
  </main>
</template>
