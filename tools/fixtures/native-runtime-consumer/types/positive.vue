<script setup lang="ts">
import { NativeButton, NativeText, NativeView } from "@vizejs/native-runtime";
const activate = () => {};
</script>

<template>
  <NativeView :gap="4" :padding="8">
    <NativeText text="Installed public props" />
    <NativeButton label="Activate" @press="activate" />
  </NativeView>
</template>

<style scoped>
/* Native layout uses typed props. */
</style>
