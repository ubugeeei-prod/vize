<script>
export const $t = (key) => `authored:${key}`;
</script>
<script setup>
const translated = $t("welcome");
</script>
<template><p id="exported-result">{{ translated }}</p></template>
