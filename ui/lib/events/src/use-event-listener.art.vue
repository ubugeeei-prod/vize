<!-- Explore a scoped native event subscription. -->
<script setup lang="ts">
import EventListenerExample from "./use-event-listener-example.vue";
import { subscription } from "./use-event-listener.play.ts";

defineArt(EventListenerExample, { title: "Event listener", status: "ready" });
</script>

<art>
  <variant default name="Subscription" :play="subscription">
    <EventListenerExample />
  </variant>
</art>
