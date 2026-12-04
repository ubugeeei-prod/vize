<!-- Exercise typed route links with native pointer and keyboard controls. -->
<script setup lang="ts">
import RouterExample from "./router-link-example.vue";
import { navigation } from "./router-link.play.ts";

defineArt(RouterExample, { title: "Router", status: "ready" });
</script>

<art>
  <variant default name="Typed navigation" :play="navigation">
    <RouterExample />
  </variant>
</art>
