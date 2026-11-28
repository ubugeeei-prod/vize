<script setup lang="ts">
import type { NativeButtonProps } from "../host-contract.js";

defineProps<NativeButtonProps>();
const emit = defineEmits<{ press: [] }>();
</script>

<template>
  <native-button :label @press="emit('press')" />
</template>

<style scoped>
/* Native layout is expressed through typed primitive props. */
</style>
