<!-- Validate a native form and keep transformed output distinct from the input. -->
<script setup lang="ts">
import { ref } from "vue";

import type { StandardSchema } from "./schema.ts";
import { useValidation } from "./use-validation.ts";

const schema: StandardSchema<string, number> = {
  "~standard": {
    version: 1,
    vendor: "example",
    validate(value) {
      return typeof value === "string" && /^\d+$/.test(value)
        ? { value: Number(value) }
        : { issues: [{ message: "Enter a positive integer", path: ["amount"] }] };
    },
  },
};
const input = ref("");
const { result, issues, pending, validate } = useValidation(schema);
function submit(): void {
  void validate(input.value).catch(() => {
    // Validator exceptions can be reported separately from invalid input.
  });
}
defineOptions({ inheritAttrs: false });
</script>

<template>
  <form v-bind="$attrs" class="validation" @submit.prevent="submit">
    <label>Amount <input v-model="input" :aria-invalid="issues.length > 0"></label>
    <button type="submit" :disabled="pending">Validate</button>
    <output aria-label="Validation result">{{
      result && !result.issues ? result.value : (issues[0]?.message ?? "Enter an amount")
    }}</output>
  </form>
</template>

<style scoped>
.validation {
  /* Arrange the field, action, and result. */
  & input[aria-invalid="true"] {
    /* Indicate invalid input without relying on color alone. */
  }
  & > output {
    /* Style validation feedback. */
  }
}
</style>
