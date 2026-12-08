<!-- Open an owned modal dialog and close it through a native dialog form. -->
<script setup lang="ts">
import { ref } from "vue";

import Dialog from "./dialog.vue";

const open = ref(false);
function openDialog(): void {
  open.value = true;
}
defineOptions({ inheritAttrs: false });
</script>

<template>
  <section v-bind="$attrs" class="dialog-example">
    <button type="button" @click="openDialog">Edit profile</button>
    <Dialog v-model:open="open" label="Edit profile">
      <form method="dialog">
        <label>Name <input name="name"></label>
        <button type="submit" value="saved">Save profile</button>
      </form>
    </Dialog>
  </section>
</template>

<style scoped>
.dialog-example {
  /* Arrange the trigger. The dialog styles live in dialog.vue. */
  & > button {
    /* Style the opening control. */
  }
}
</style>
