<!-- Explore explicit HTTP request state. -->
<script setup lang="ts">
import FetchExample from "./use-fetch-example.vue";
import { requestState } from "./use-fetch.play.ts";

defineArt(FetchExample, { title: "HTTP request", status: "ready" });
</script>

<art>
  <variant default name="Request state" :play="requestState">
    <FetchExample />
  </variant>
</art>
