<script setup lang="ts">
definePageMeta({ publicQa: "meta-one" });
const route = useRoute();
const count = ref(0);
</script>

<template>
  <main>
    <button id="counter" @click="count++">{{ count }}</button>
    <p id="page-meta">{{ route.meta.publicQa }}</p>
  </main>
</template>
