<script setup lang="ts">
import { getCurrentInstance, ref } from "vue";
import { late, shared } from "../shared";

const props = defineProps<{ label: string }>();
const script = "script-one";
const clicks = ref(0);
const note = (getCurrentInstance()?.type as { note?: string } | undefined)?.note;
</script>

<template>
  <section id="leaf">
    <p id="template">template-one</p>
    <p id="script">{{ props.label }} {{ script }}</p>
    <p id="shared">{{ shared }}</p>
    <p id="note">{{ note }}</p>
    <button id="counter" type="button" @click="clicks++">{{ clicks }}</button>
  </section>
</template>

<style scoped>
#template {
  color: rgb(1, 2, 3);
}
</style>

<note>note-one</note>
