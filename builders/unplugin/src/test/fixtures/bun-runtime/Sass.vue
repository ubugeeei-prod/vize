<script setup lang="ts">
defineProps<{ label: string }>();
</script>

<template>
  <span class="sass">{{ label }}</span>
</template>

<style lang="scss">
$accent: navy;
.sass {
  color: $accent;
}
</style>
