<!-- Count native button activations. -->
<script setup lang="ts">
import { ref } from "vue";
import Button from "./button.vue";

const count = ref(0);
</script>

<template>
  <Button @click="() => count++">Activated {{ count }} times</Button>
</template>
