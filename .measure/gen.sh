cat > a/tsconfig.json <<'J'
{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"Bundler","noEmit":true,"skipLibCheck":true,"jsx":"preserve","lib":["ES2022","DOM"]},"include":["src/**/*"]}
J
cat > a/src/use-counter.ts <<'T'
import { ref } from 'vue'
export function useCounter(start: number) {
  const count = ref(start)
  async function load(): Promise<number> { return count.value }
  return { count, load }
}
T
for i in $(seq 0 119); do cat > a/src/Comp$i.vue <<S
<script setup lang="ts">
import { computed } from 'vue'
import { useCounter } from './use-counter'
interface Item { id: number; name: string }
const props = defineProps<{ items: Item[] }>()
const { count, load } = useCounter($i)
const total = computed(() => props.items.length + count.value)
async function select(id: number): Promise<void> { count.value = id; await load() }
</script>
<template>
  <ul>
    <li v-for="item in props.items" :key="item.id" :title="item.name" @click="select(item.id)">{{ item.name }} {{ total }}</li>
  </ul>
</template>
S
done
