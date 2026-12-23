<script setup lang="ts">
enum Fruit { Apple, Banana }
declare const counts: number[];
declare const fruits: Fruit[];
async function resolved(): Promise<Fruit> { return Promise.resolve(1 as number); }
async function kept(): Promise<Fruit> { return Promise.resolve(Fruit.Apple); }
async function listed(): Promise<Fruit[]> { return counts; }
async function same(): Promise<Fruit[]> { return fruits; }
async function mixed(): Promise<Fruit | number[]> { return counts; }
void [resolved, kept, listed, same, mixed];
</script>
