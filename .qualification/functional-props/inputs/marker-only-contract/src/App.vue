<script setup lang="ts">
import type { VNode } from "vue";
import type { $PropChecker } from "vize:virtual-ts";
declare const Marked: { readonly __vizeComponentMarker: true; <T>(props: { value: T }): VNode };
declare const marked: $PropChecker<typeof Marked, { value: string }, { key?: string }>;
marked({ value: 1 });
marked({ value: "valid" });
</script>
<template><div /></template>
