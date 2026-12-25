// Generated from canonical instance-props predicates. Do not edit.
import type { $ComponentRawProps, IsAny as $IsAny } from "./virtual-ts.js" with {
  "resolution-mode": "import",
};
type $UsageInstanceRawProps<C, I> =
  NoInfer<C> extends { readonly __vizeComponentMarker: true }
    ? $ComponentRawProps<C>
    : 0 extends 1 & I
      ? $ComponentRawProps<C>
      : NoInfer<I> extends { $props: infer __P }
        ? unknown extends __P
          ? Record<string, unknown>
          : __P
        : $ComponentRawProps<C>;
type $UsageInstanceProps<C, I> =
  NoInfer<C> extends { __vizeCheck: infer __F }
    ? $IsAny<__F> extends true
      ? $UsageInstanceRawProps<C, I>
      : Record<string, unknown>
    : $UsageInstanceRawProps<C, I>;
export type { $UsageInstanceProps };
