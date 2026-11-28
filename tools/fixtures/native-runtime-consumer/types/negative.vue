<script setup lang="ts">
import { NativeButton, NativeText, NativeView } from "@vizejs/native-runtime";
</script>

<template>
  <NativeView gap="wide">
    <NativeText :text="42" />
    <NativeText />
    <NativeButton :label="false" />
  </NativeView>
</template>

<style scoped>
/* This intentionally invalid installed consumer must fail type checking. */
</style>
