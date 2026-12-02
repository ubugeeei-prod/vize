<script setup lang="ts">
defineProps<{ active: boolean }>();

const tw = (...classes: Array<string | false>) => classes.filter(Boolean).join(" ");
</script>

<template>
  <section class="bg-brand p-gutter tab-4 theme-midnight:p-2 rounded-wer js-card">
    <h2 class="card-title font-bold">Title</h2>
    <p :class="tw('text-sm p-2 p-4', active && 'font-bold')">Card</p>
    <p class="hover:p-4 p-2 group peer/label">Body</p>
  </section>
</template>

<style scoped>
.card-title {
  color: var(--color-brand);
}
</style>
