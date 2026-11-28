<script setup lang="ts">
import type { NativeTextProps } from "../host-contract.js";

defineProps<NativeTextProps>();
</script>

<template>
  <native-text :text />
</template>

<style scoped>
/* Native layout is expressed through typed primitive props. */
</style>
