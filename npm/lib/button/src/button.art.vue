<!-- Explore native button activation and loading states. -->
<script setup lang="ts">
import ButtonExample from "./button-example.vue";
import { activation } from "./button.play.ts";

defineArt(ButtonExample, { title: "Button", status: "ready" });
</script>

<art>
  <variant default name="Activation" :play="activation">
    <ButtonExample />
  </variant>
</art>
