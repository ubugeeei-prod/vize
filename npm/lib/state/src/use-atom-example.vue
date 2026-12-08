<!-- Own a counter and its derived value in one local store. -->
<script setup lang="ts">
import { atom, derivedAtom } from "./atom.ts";
import { createStore } from "./create-store.ts";
import { useAtom, useAtomValue } from "./use-atom.ts";

const count = atom(0);
const doubled = derivedAtom((get) => get(count) * 2);
const store = createStore();
const value = useAtom(store, count);
const total = useAtomValue(store, doubled);
function increment(): void {
  value.value++;
}
defineOptions({ inheritAttrs: false });
</script>

<template>
  <section v-bind="$attrs" class="counter">
    <button type="button" @click="increment">Increment {{ value }}</button>
    <output aria-label="Double">{{ total }}</output>
  </section>
</template>

<style scoped>
.counter {
  /* Arrange the counter and output. */
  & > button {
    /* Style the increment control. */
  }
  & > output {
    /* Style the derived value. */
  }
}
</style>
