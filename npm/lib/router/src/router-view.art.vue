<!-- Inspect inferred route data through a renderless view. -->
<script setup lang="ts">
import ViewExample from "./router-view-example.vue";
import { loadedView } from "./router-view.play.ts";

defineArt(ViewExample, { title: "Route view", status: "ready" });
</script>

<art>
  <variant default name="Loaded page" :play="loadedView">
    <ViewExample />
  </variant>
</art>
