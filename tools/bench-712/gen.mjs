import {mkdirSync,writeFileSync} from "node:fs";const d=process.argv[2],n=+process.argv[3];mkdirSync(d+"/src",{recursive:true});
writeFileSync(d+"/tsconfig.json",JSON.stringify({compilerOptions:{target:"ESNext",module:"ESNext",moduleResolution:"Bundler",strict:true,noEmit:true,skipLibCheck:true,lib:["ESNext","DOM"]},include:["src"]}));
for(let i=0;i<n;i++)writeFileSync(`${d}/src/C${i}.vue`,`<script setup lang="ts">
import { computed, ref } from "vue";
${i?`import Child from "./C${i-1-(i-1)%7}.vue";`:""}
interface Item { id: number; name: string; tags: string[] }
const props = defineProps<{ title: string; items: Item[]; active?: boolean }>();
const emit = defineEmits<{ select: [item: Item]; close: [] }>();
const query = ref("");
const shown = computed(() => props.items.filter((item) => item.name.includes(query.value)));
async function load(): Promise<Item[]> { return props.items; }
load();
</script>
<template>
  <section :class="{ active }"><h2>{{ title }} ${i}</h2><input v-model="query" />
    <ul><li v-for="item in shown" :key="item.id" @click="emit('select', item)">{{ item.name.toUpperCase() }} <b v-for="tag in item.tags" :key="tag">{{ tag }}</b></li></ul>
    ${i?`<Child title="x" :items="items" @select="(item) => emit('select', item)" />`:""}
  </section>
</template>
`)
