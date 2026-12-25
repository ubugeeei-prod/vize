<script setup lang="ts">
import LiveLeaf from "../components/LiveLeaf.vue";
import PluginOrder from "../components/PluginOrder.vue";

declare const __RELEASE__: string;
const release = __RELEASE__;
</script>

<template>
  <main>
    <h1 id="release">{{ release }}</h1>
    <p id="whitespace">
      <b>a</b>
      <i>b</i>
    </p>
    <LiveLeaf label="leaf" />
    <PluginOrder />
  </main>
</template>
