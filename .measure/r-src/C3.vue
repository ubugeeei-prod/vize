<script setup lang="ts">
import { Fruit, type Size } from "fruit-types";
declare const branded: number & { readonly brand: "count" };
declare const text: `s${string}`;
let fruit: Fruit | undefined;
fruit = branded;
const size = text as Size;
let ripe: Fruit = Fruit.Apple;
ripe += 1;
ripe++;
let count = 0;
count += 1;
void [fruit, size, ripe, count];
</script>
