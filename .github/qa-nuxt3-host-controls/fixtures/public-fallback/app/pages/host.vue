<script setup lang="ts">
definePageMeta({ publicQa: "authored-fallback" });
const route = useRoute();
const count = ref(0);
</script>

<template>
  <main>
    <button id="counter" @click="count++">{{ count }}</button>
    <p id="host-meta">{{ route.meta.publicQa }}</p>
  </main>
</template>
