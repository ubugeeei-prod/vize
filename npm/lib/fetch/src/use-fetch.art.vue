<!-- Explore explicit HTTP request state. -->
<script setup lang="ts">
import FetchExample from "./use-fetch-example.vue";
import { requestState } from "./use-fetch.play.ts";

defineArt(FetchExample, { title: "HTTP request", status: "ready" });
</script>

<art>
  <variant name="Request state" default :play="requestState">
    <FetchExample />
  </variant>
</art>
