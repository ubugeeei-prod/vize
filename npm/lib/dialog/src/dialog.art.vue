<!-- Explore native modal interactions, focus restoration, and form submission. -->
<script setup lang="ts">
import DialogExample from "./dialog-example.vue";
import { dialogForm } from "./dialog.play.ts";

defineArt(DialogExample, { title: "Dialog", status: "ready" });
</script>

<art>
  <variant name="Profile form" default :play="dialogForm">
    <DialogExample />
  </variant>
</art>
