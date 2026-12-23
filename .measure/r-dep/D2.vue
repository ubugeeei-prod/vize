<script setup lang="ts">
/** @deprecated use kept */
const gone = 1;
/** @deprecated */
function dropped() { return gone; }
const kept = gone + 1;
function outer() { /** @deprecated inner */ const nested = 1; return nested + kept; }
void [dropped(), outer()];
</script>
<template><p>{{ gone }} {{ kept }} {{ dropped() }}</p></template>
