<!-- Explore an owned shared query cache. -->
<script setup lang="ts">
import QueryExample from "./use-query-example.vue";
import { sharedQuery } from "./use-query.play.ts";

defineArt(QueryExample, { title: "Query cache", status: "ready" });
</script>

<art>
  <variant name="Cached message" default :play="sharedQuery">
    <QueryExample />
  </variant>
</art>
