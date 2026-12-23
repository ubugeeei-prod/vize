<script setup lang="ts">
import { api } from "./legacy";
const { old, run } = api;
let later = old;
later += old;
void [later, run, () => old];
</script>
<template><p>{{ old }} {{ later }}</p></template>
