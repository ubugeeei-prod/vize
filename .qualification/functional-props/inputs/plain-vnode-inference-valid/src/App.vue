<script setup lang="ts">
import { NoCtx } from "./libs";
</script>
<template>
  <NoCtx :items="[1, 2]" :item-size="item => item.toFixed().length" :buffer="200" />
</template>
