import type { VNode } from "vue";
import type { $ComponentRawProps, $PropChecker } from "vize/virtual-ts";

declare const Generic: <T>(props: { items: T[] }) => VNode;
declare const generic: $PropChecker<typeof Generic, $ComponentRawProps<typeof Generic>, { key?: string }>;
generic({ items: [1, 2] });

declare const Plain: (props: { value: string }) => VNode;
declare const plain: $PropChecker<typeof Plain, { value: string }, { key?: string }>;
plain({ value: "valid" });
plain({ value: 1 });

declare const Hybrid: {
  new(props: { value: string }): { $props: { value: string } };
  <T>(props: { value: T }): VNode;
};
declare const hybrid: $PropChecker<typeof Hybrid, $ComponentRawProps<typeof Hybrid>, { key?: string }>;
hybrid({ value: "valid" });
hybrid({ value: 1 });

declare const Marked: {
  readonly __vizeComponentMarker: true;
  <T>(props: { value: T }): VNode;
};
declare const marked: $PropChecker<typeof Marked, { value: string }, { key?: string }>;
marked({ value: "valid" });
marked({ value: 1 });
