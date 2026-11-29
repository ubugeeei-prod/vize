<script setup lang="ts">
defineProps<{ disabled?: boolean }>();
</script>

<template>
  <button :disabled="disabled"><slot /></button>
</template>
