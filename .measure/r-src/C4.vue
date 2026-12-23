<script setup lang="ts">
enum Single { Only }
enum Fruit { Apple, Banana }
enum Vegetable { Carrot }
declare const single: Single & { readonly brand: "single" };
declare const fruit: Fruit & { readonly brand: "fruit" };
declare const vegetable: Vegetable & { readonly brand: "vegetable" };
let only: Single;
only = single;
let picked: Fruit;
picked = fruit;
picked = vegetable;
void [only, picked];
</script>
