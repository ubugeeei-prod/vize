<script setup lang="ts">
const order: string = "authored";
</script>

<template>
  <p id="plugin-order">{{ order }} TEMPLATE_TOKEN</p>
  <p id="plugin-src">src</p>
</template>

<style scoped>
#plugin-order {
  color: rgb(9, 9, 9);
}
</style>

<style src="./plugin-order.css"></style>
