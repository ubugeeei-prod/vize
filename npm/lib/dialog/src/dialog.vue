<!-- A native modal or non-modal dialog with explicit ownership of its open state and attributes. -->
<script setup lang="ts">
import { onBeforeUnmount, useTemplateRef, watch } from "vue";

interface DialogProps {
  /** Accessible dialog name. Keep it concise and meaningful without surrounding context. */
  label: string;
  /** Modal contains focus and makes the page inert. Defaults to `modal`. */
  mode?: "modal" | "non-modal";
  /** Prevent native Escape cancellation. Defaults to false. */
  preventEscape?: boolean;
  /** Close when a pointer activates the backdrop outside the dialog's bounds. Defaults to false. */
  closeOnBackdrop?: boolean;
}

const { label, mode = "modal", preventEscape, closeOnBackdrop } = defineProps<DialogProps>();

const emit = defineEmits<{
  /** Native cancellation. preventDefault keeps the dialog open. */
  cancel: [event: Event];
  /** Native close, including a form with method="dialog". */
  close: [returnValue: string];
}>();
defineSlots<{
  /** Dialog content. Native autofocus and method="dialog" forms retain their meaning. */
  default(props: { close: (returnValue?: string) => void }): unknown;
}>();
defineOptions({ name: "BaseDialog", inheritAttrs: false });

/** Bind with v-model:open. Initially closed. */
const open = defineModel<boolean>("open", { default: false });
const dialog = useTemplateRef<HTMLDialogElement>("dialog");

function close(returnValue = ""): void {
  dialog.value?.close(returnValue);
}

watch(
  [open, dialog, () => mode],
  ([visible, element], previous) => {
    if (element === null || !element.isConnected) return;
    if (!visible) {
      if (element.open) element.close();
      return;
    }
    if (element.open && previous[2] !== mode) element.close();
    if (!element.open) {
      element.returnValue = "";
      if (mode === "modal") element.showModal();
      else element.show();
    }
  },
  { flush: "post" },
);

function onCancel(event: Event): void {
  if (preventEscape) event.preventDefault();
  emit("cancel", event);
}

function onClose(): void {
  const element = dialog.value;
  // Native close events are queued. A previous close must not shut a newly opened dialog.
  if (element === null || element.open) return;
  open.value = false;
  emit("close", element.returnValue);
}

function onBackdropClick(event: MouseEvent): void {
  const element = dialog.value;
  if (!closeOnBackdrop || element === null || event.target !== element) return;
  const bounds = element.getBoundingClientRect();
  if (
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom
  )
    close();
}

watch(dialog, (element, _previous, onCleanup) => {
  if (element === null) return;
  // The native backdrop belongs to the dialog's top layer and has no separate DOM element.
  element.addEventListener("click", onBackdropClick);
  onCleanup(() => element.removeEventListener("click", onBackdropClick));
});

onBeforeUnmount(() => dialog.value?.close());
</script>

<template>
  <dialog
    v-bind="$attrs"
    ref="dialog"
    class="dialog"
    :aria-label="label"
    @cancel="onCancel"
    @close="onClose"
  >
    <slot :close />
  </dialog>
</template>

<style scoped>
.dialog {
  /* Set spacing, typography, color, and borders here. */

  &:open {
    /* Visible content. */
  }

  &::backdrop {
    /* Modal backdrop. */
  }

  &:focus-visible {
    /* Preserve the native keyboard focus indicator. */
  }
}
</style>
