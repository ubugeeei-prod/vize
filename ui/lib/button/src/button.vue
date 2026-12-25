<!-- A native button with disabled and loading states, ready for local styling. -->
<script setup lang="ts">
/** Props forwarded to the native button. Other native attributes also fall through. */
interface ButtonProps {
  /** Native form behavior. Defaults to `button` to avoid accidental submission. */
  type?: "button" | "submit" | "reset";
  /** Prevent activation and remove the button from sequential focus. Defaults to false. */
  disabled?: boolean;
  /** Mark work in progress and prevent another activation. Defaults to false. */
  loading?: boolean;
}

const { type = "button", disabled, loading } = defineProps<ButtonProps>();

const emit = defineEmits<{
  /** Native activation by a pointer, keyboard, or assistive technology. */
  click: [event: MouseEvent];
}>();

defineSlots<{
  /** Button content, including its accessible name. */
  default(): unknown;
}>();

defineOptions({ name: "BaseButton", inheritAttrs: false });

function onClick(event: MouseEvent): void {
  emit("click", event);
}
</script>

<template>
  <button
    v-bind="$attrs"
    class="button"
    :type
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
    :data-loading="loading ? '' : undefined"
    @click="onClick"
  >
    <slot />
  </button>
</template>

<style scoped>
.button {
  /* Set spacing, typography, color, and borders here. */

  &:hover:not(:disabled) {
    /* Pointer hover. */
  }

  &:focus-visible {
    /* Preserve a visible keyboard focus indicator. */
  }

  &:disabled {
    /* Disabled, including work in progress. */
  }

  &[data-loading] {
    /* Work in progress. */
  }
}
</style>
