<script setup lang="ts">
import { count, fruits, put, wrap, type Box, type Fruit } from "fruit-types";
put(fruits, 0);
put({ value: count }, count);
wrap<Fruit>(1);
wrap(true);
const box: Box<Fruit> = { value: 1 };
declare const numbers: Box<number>;
const copied: Box<Fruit> = numbers;
void [box, copied];
</script>
