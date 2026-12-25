<script setup vapor lang="ts">
import { ref } from "vue";
import { store } from "../store";

const script = "vapor-script-one";
const clicks = ref(0);
</script>

<template>
  <p id="vapor-template">vapor-template-one</p>
  <p id="vapor-script">{{ script }}</p>
  <p id="vapor-store">{{ store }}</p>
  <button id="vapor-counter" type="button" @click="clicks++">{{ clicks }}</button>
  <button id="vapor-store-add" type="button" @click="store++">add</button>
</template>

<style scoped>
#vapor-template {
  color: rgb(4, 5, 6);
}
</style>
