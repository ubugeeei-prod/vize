<script setup lang="ts">
import { getCurrentInstance, inject, version } from "vue";
import { routerKey, useRouter } from "vue-router";
import VaporLeaf from "./VaporLeaf.vue";
import { store } from "../store";

const app = getCurrentInstance()?.appContext.app;
const identities = [
  `app ${app?.version === version}`,
  `router ${inject(routerKey) === useRouter()}`,
  `global ${app?.config.globalProperties.$router === useRouter()}`,
  `vapor ${(VaporLeaf as { __vapor?: boolean }).__vapor === true}`,
  `vdom ${(getCurrentInstance()?.type as { __vapor?: boolean } | undefined)?.__vapor === undefined}`,
].join(", ");
</script>

<template>
  <p id="identities">{{ identities }}</p>
  <p id="vdom-store">{{ store }}</p>
  <button id="vdom-store-add" type="button" @click="store++">add</button>
</template>
