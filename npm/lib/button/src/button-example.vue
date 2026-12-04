<!-- Count native button activations. -->
<script setup lang="ts">
import { ref } from "vue";
import Button from "./button.vue";

const count = ref(0);

function incrementCount(): void {
  count.value++;
}
</script>

<template>
  <Button @click="incrementCount">Activated {{ count }} times</Button>
</template>
