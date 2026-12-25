<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<{ label: string }>();
const count = ref<number>(0);
</script>

<template>
  <button class="counter" :class="$style.accent" @click="count++">
    {{ props.label }}: {{ count }}
  </button>
</template>

<style scoped>
.counter {
  color: rgb(11, 22, 33);
}
</style>

<style module>
.accent {
  font-weight: 700;
}
</style>
