<!-- Exercise typed navigation, loaded views, and owned history together. -->
<script setup lang="ts">
import RouterExample from "./create-router-example.vue";
import { routerHistory } from "./create-router.play.ts";

defineArt(RouterExample, { title: "Router", status: "ready" });
</script>

<art>
  <variant default name="Navigation and history" :play="routerHistory">
    <RouterExample />
  </variant>
</art>
