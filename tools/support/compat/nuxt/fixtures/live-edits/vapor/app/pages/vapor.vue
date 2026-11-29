<script setup vapor lang="ts">
import { useRoute } from "vue-router";
import VaporLeaf from "../components/VaporLeaf.vue";
import VdomLeaf from "../components/VdomLeaf.vue";

const route = useRoute();
</script>

<template>
  <main>
    <h1 id="vapor-route">{{ route.path }}</h1>
    <VaporLeaf />
    <VdomLeaf />
  </main>
</template>
