<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<{ name: string }>();
const count = ref(0);
</script>

<template>
  <section class="greeting">
    <h1 :class="$style.title">Hello, {{ props.name }}!</h1>
    <button type="button" class="themed" @click="count++">clicked {{ count }}</button>
  </section>
</template>

<style scoped>
.greeting {
  color: tomato;
}
</style>

<style module>
.title {
  font-weight: 700;
}
</style>

<style src="./theme.css"></style>
