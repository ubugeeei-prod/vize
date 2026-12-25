<!-- Explore isolated atom values and their derived output. -->
<script setup lang="ts">
import StateExample from "./use-atom-example.vue";
import { counter } from "./use-atom.play.ts";

defineArt(StateExample, { title: "Atom state", status: "ready" });
</script>

<art>
  <variant default name="Local counter" :play="counter">
    <StateExample />
  </variant>
</art>
