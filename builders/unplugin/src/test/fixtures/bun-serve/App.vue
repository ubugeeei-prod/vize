<script setup lang="ts">
const props = defineProps<{ title: string }>();
</script>

<template>
  <main class="shell">
    <h1 :class="$style.heading">{{ props.title }} from the Bun dev server</h1>
  </main>
</template>

<style scoped>
.shell {
  color: tomato;
}
</style>

<style module>
.heading {
  letter-spacing: 0.1em;
}
</style>
