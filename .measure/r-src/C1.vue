<script setup lang="ts">
import { count, type Choice, type Fruit } from "fruit-types";
let maybe: Fruit | undefined;
maybe = count;
maybe = undefined;
let choice: Choice;
choice = count as never as number as 1;
choice = "any text";
let plain: string | number | undefined;
plain = count;
const options: { fruit?: Fruit; done: boolean }[] = [{ fruit: count, done: true }];
const inferred = [{ fruit: count, done: true }];
void [maybe, choice, plain, options, inferred];
</script>
