<!-- Explore native modal interactions, focus restoration, and form submission. -->
<script setup lang="ts">
import DialogExample from "./dialog-example.vue";
import { dialogForm } from "./dialog.play.ts";

defineArt(DialogExample, { title: "Dialog", status: "ready" });
</script>

<art>
  <variant default name="Profile form" :play="dialogForm">
    <DialogExample />
  </variant>
</art>
