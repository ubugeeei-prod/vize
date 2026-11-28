<script setup lang="ts">
import { ref } from "vue";
import { NativeView, NativeText, NativeButton } from "@vizejs/native-runtime";

const count = ref(0);
</script>

<template>
  <NativeView :gap="16" :padding="24">
    <NativeText :text="`Count: ${count}`" />
    <NativeButton label="Increment" @press="count++" />
  </NativeView>
</template>

<style scoped>
/* Native layout is expressed through typed primitive props. */
</style>
