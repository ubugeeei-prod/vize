<!-- A native modal or non-modal dialog with explicit ownership of its open state and attributes. -->
<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, useTemplateRef, watch } from "vue";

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
let internalCloses = 0;
let notifiedClosed = false;
let requestedClose = false;
let backdropPointer: number | undefined;
let backdropReleased = false;

function close(returnValue = ""): void {
  const element = dialog.value;
  if (element?.open) {
    requestedClose = true;
    element.close(returnValue);
  }
}

function synchronize(): void {
  const element = dialog.value;
  if (element === null || !element.isConnected) return;
  if (requestedClose) return;
  if (!open.value) {
    if (element.open) element.close();
    return;
  }
  if (element.open && element.matches(":modal") !== (mode === "modal")) {
    internalCloses++;
    element.close();
  }
  if (!element.open) {
    notifiedClosed = false;
    element.returnValue = "";
    if (mode === "modal") element.showModal();
    else element.show();
  }
}

watch(
  [open, dialog, () => mode],
  ([visible], previous) => {
    if (visible && !previous[0]) requestedClose = false;
    synchronize();
  },
  { flush: "post" },
);
onActivated(synchronize);
onDeactivated(() => {
  // Removal retains an open dialog's attribute. A closed element instead has a native close pending.
  if (open.value && dialog.value?.open === false && !notifiedClosed) requestedClose = true;
});

function onCancel(event: Event): void {
  if (preventEscape) event.preventDefault();
  emit("cancel", event);
}

function onClose(): void {
  if (internalCloses > 0) {
    internalCloses--;
    return;
  }
  const element = dialog.value;
  // Native close events are queued. A previous close must not shut a newly opened dialog.
  if (element === null || element.open || notifiedClosed) return;
  notifiedClosed = true;
  requestedClose = false;
  open.value = false;
  emit("close", element.returnValue);
}

function outside(event: MouseEvent): boolean {
  const element = dialog.value;
  if (element === null || event.target !== element) return false;
  const bounds = element.getBoundingClientRect();
  return (
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom
  );
}

function onPointerDown(event: PointerEvent): void {
  backdropReleased = false;
  backdropPointer =
    event.isPrimary && event.button === 0 && outside(event) ? event.pointerId : undefined;
}

function onPointerUp(event: PointerEvent): void {
  backdropReleased = event.pointerId === backdropPointer && outside(event);
  backdropPointer = undefined;
}

function onPointerCancel(): void {
  backdropPointer = undefined;
  backdropReleased = false;
}

function onBackdropClick(event: MouseEvent): void {
  const dismiss = closeOnBackdrop && backdropReleased && outside(event);
  onPointerCancel();
  if (dismiss) close();
}

watch(dialog, (element, _previous, onCleanup) => {
  if (element === null) return;
  // The native backdrop belongs to the dialog's top layer and has no separate DOM element.
  element.addEventListener("click", onBackdropClick);
  element.addEventListener("pointerdown", onPointerDown);
  element.addEventListener("pointerup", onPointerUp);
  element.addEventListener("pointercancel", onPointerCancel);
  onCleanup(() => {
    element.removeEventListener("click", onBackdropClick);
    element.removeEventListener("pointerdown", onPointerDown);
    element.removeEventListener("pointerup", onPointerUp);
    element.removeEventListener("pointercancel", onPointerCancel);
    onPointerCancel();
  });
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
