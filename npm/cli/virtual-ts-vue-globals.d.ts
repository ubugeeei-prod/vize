// Vue's public component attrs and template context, global in a program whose
// Content Mapper modules read the SDK helpers. The helper gate admits this SDK
// only where its `vue` is the source file's own, so these resolve to the same
// declarations each projection would otherwise name itself.
import type { $EmitListeners, $FallthroughProps } from "./virtual-ts.js" with {
  "resolution-mode": "import",
};

declare global {
  // @ts-ignore TS2694/TS2307: a `vue` without `ComponentPublicInstance` must degrade template context extras to unchecked, never error.
  type __Ctx = import("vue").ComponentPublicInstance;
  type $VueVNodeProps = import("vue").VNodeProps;
  type $VueAllowedComponentProps = import("vue").AllowedComponentProps;
  type $VueComponentCustomProps = import("vue").ComponentCustomProps;
  type $PublicComponentAttrs = ({ v: $VueVNodeProps } extends {
    v: { readonly __vizeUnresolved: true };
  }
    ? {}
    : $VueVNodeProps) &
    ({ v: $VueAllowedComponentProps } extends { v: { readonly __vizeUnresolved: true } }
      ? {}
      : $VueAllowedComponentProps) &
    ({ v: $VueComponentCustomProps } extends { v: { readonly __vizeUnresolved: true } }
      ? {}
      : $VueComponentCustomProps);
  // A per-prop contract: `V` unless the literal names a declared prop, listener
  // or public attr, or an optional fallthrough prop.
  type $AttrValue<R, K, C, V, P = never> = K extends (
    [P] extends [never]
      ?
          | (R extends unknown ? keyof R : never)
          | keyof $EmitListeners<C>
          | keyof import("vue").VNodeProps
          | keyof import("vue").AllowedComponentProps
          | keyof import("vue").ComponentCustomProps
      : keyof P
  )
    ? unknown
    : $FallthroughProps<C> extends infer F
      ? K extends keyof F
        ? {} extends Pick<F, K>
          ? V
          : unknown
        : V
      : V;
}

export {};
