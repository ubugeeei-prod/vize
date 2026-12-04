<!-- Explore transformed Standard Schema validation. -->
<script setup lang="ts">
import ValidationExample from "./use-validation-example.vue";
import { validInput } from "./use-validation.play.ts";

defineArt(ValidationExample, { title: "Schema validation", status: "ready" });
</script>

<art>
  <variant name="Transformed input" default :play="validInput">
    <ValidationExample />
  </variant>
</art>
