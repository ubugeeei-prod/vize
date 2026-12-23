<script setup lang="ts">
import { Fruit, Size, count, fill, loose, pick } from "fruit-types";
pick(() => {}, true, 1);
pick(() => {}, true, count);
pick(() => {}, true, Fruit.Apple);
fill(loose);
let size: Size = Size.Small;
size = "large" as string as Size;
void size;
</script>
