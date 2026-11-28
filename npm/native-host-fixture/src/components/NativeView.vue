<script setup lang="ts">
import type { NativeViewProps } from "../host-contract.js";

const { gap = 0, padding = 0 } = defineProps<NativeViewProps>();
defineSlots<{ default(): unknown }>();
</script>

<template>
  <native-view :gap :padding><slot /></native-view>
</template>

<style scoped>
/* Native layout is expressed through typed primitive props. */
</style>
