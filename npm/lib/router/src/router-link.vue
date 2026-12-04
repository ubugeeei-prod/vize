<!-- A typed native link that preserves modified clicks and browser navigation behavior. -->
<script setup lang="ts" generic="Routes extends RouteMap">
import { computed } from "vue";

import type { RouteMap, RouteTarget } from "./define-route.ts";
import type { NavigationResult, Router } from "./create-router.ts";

interface RouterLinkProps {
  /** Explicit router ownership also supplies inference for route names and parameters. */
  router: Router<Routes>;
  /** Named route. Parameters follow its literal path. */
  to: RouteTarget<NoInfer<Routes>>;
  /** Replace the current entry instead of appending one. Defaults to false. */
  replace?: boolean;
  /** Mark only an exact pathname match active. Defaults to false. */
  exact?: boolean;
}

const { router, to, replace, exact } = defineProps<RouterLinkProps>();
const emit = defineEmits<{
  /** Native click. Calling preventDefault retains complete control over the navigation. */
  click: [event: MouseEvent];
  /** Terminal outcome of a navigation initiated by this link. */
  navigate: [result: NavigationResult<Routes>];
}>();
defineSlots<{
  /** Link content and reactive navigation state. */
  default?(props: { active: boolean; pending: boolean }): unknown;
}>();
defineOptions({ name: "RouterLink", inheritAttrs: false });

const href = computed(() => router.resolve(to));
function normalizedPathname(value: string): string {
  return value.replace(/%[a-f\d]{2}/gi, (escape) => escape.toUpperCase()).replace(/\/$/, "") || "/";
}
const pathname = computed(() =>
  normalizedPathname(new URL(href.value, "https://router.invalid").pathname),
);
const currentPathname = computed(() =>
  normalizedPathname(router.state.value.current?.pathname ?? "/"),
);
const exactActive = computed(
  () => router.state.value.current !== undefined && currentPathname.value === pathname.value,
);
const active = computed(
  () =>
    exactActive.value ||
    (!exact &&
      router.routes[to.name]?.path !== "/" &&
      currentPathname.value.startsWith(`${pathname.value}/`)),
);
const pending = computed(() => router.state.value.pending?.href === href.value);

/** Keep native link destinations local even when a caller supplies a custom Router port. */
function safeURL(value: string): string {
  const url = new URL(value, "https://router.invalid");
  if (!value.startsWith("/") || url.origin !== "https://router.invalid")
    throw new TypeError("Router links require a local absolute pathname");
  return `${url.pathname}${url.search}${url.hash}`;
}

function onClick(event: MouseEvent): void {
  emit("click", event);
  const element = event.currentTarget as HTMLAnchorElement;
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.shiftKey ||
    element.hasAttribute("download")
  )
    return;
  if (element.target && element.target.toLowerCase() !== "_self") return;
  event.preventDefault();
  void router.navigate(to, replace ? { replace: true } : undefined).then(
    (result) => emit("navigate", result),
    (error: unknown) => emit("navigate", { status: "error", error }),
  );
}
</script>

<template>
  <a
    v-bind="$attrs"
    class="router-link"
    :href="safeURL(href)"
    :aria-current="exactActive ? 'page' : undefined"
    :aria-busy="pending || undefined"
    :data-active="active ? '' : undefined"
    :data-pending="pending ? '' : undefined"
    @click="onClick"
  >
    <slot :active :pending />
  </a>
</template>

<style scoped>
.router-link {
  /* Style the native link without removing its keyboard focus indicator. */

  &:hover {
    /* Pointer hover. */
  }

  &:focus-visible {
    /* Visible keyboard focus. */
  }

  &[data-active] {
    /* The current path or one of its parent links. */
  }

  &[data-pending] {
    /* Its destination is loading. */
  }
}
</style>
