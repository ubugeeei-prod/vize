// Generated from canonical component raw-prop helpers. Do not edit.
import type { $IsAny } from "./generated/content-mapper-types.js" with {
  "resolution-mode": "import",
};
type $PublicProps<C> = C extends abstract new (...args: any[]) => infer __I
  ? $IsAny<__I> extends true
    ? Record<string, unknown>
    : __I extends { $props: infer __P }
      ? __P
      : Record<string, unknown>
  : C extends (props: infer __P, ...args: any[]) => any
    ? __P
    : {};
type $GeneratedStaticRawProps<C> = C extends { readonly __vizeRawProps?: infer __P }
  ? unknown extends __P
    ? $PublicProps<C>
    : __P
  : $PublicProps<C>;
type $PickInstanceProps<I, K> = I extends { $props: infer __P }
  ? Pick<__P, Extract<keyof __P, K>>
  : unknown;
type $IntersectedConstructorProps<C, P, K> = [K] extends [never]
  ? P
  : C extends { new (): infer __A; new (): infer __B; new (): infer __D; new (): infer __E }
    ? P &
        $PickInstanceProps<__A, K> &
        $PickInstanceProps<__B, K> &
        $PickInstanceProps<__D, K> &
        $PickInstanceProps<__E, K>
    : P;
type $OwnPropKeys<P> = keyof P | `on${string}`;
type $WrapperAddedProps<C, P> = C extends {
  setup?: {
    (this: void, props: infer __A, ctx: any): any;
    (this: void, props: infer __B, ctx: any): any;
  };
}
  ? C extends {
      setup?: {
        (this: void, props: infer __X, ctx: any): any;
        (this: void, props: any, ctx: any): any;
        (this: void, props: any, ctx: any): any;
      };
    }
    ? $IntersectedConstructorProps<
        C,
        P,
        Exclude<keyof __X | keyof __A | keyof __B, $OwnPropKeys<P>>
      >
    : $IntersectedConstructorProps<C, P, Exclude<keyof __A | keyof __B, $OwnPropKeys<P>>>
  : P;
type $ComponentRawProps<
  C,
  __P = C extends { readonly __vizeComponentMarker: true; mixins?: infer __M }
    ? unknown extends __M
      ? C extends { new (): { readonly __vizeRawProps?: infer __R } }
        ? unknown extends __R
          ? $GeneratedStaticRawProps<C>
          : __R
        : $GeneratedStaticRawProps<C>
      : C extends { readonly __vizeAuthoredOptions: true }
        ? C extends { new (): { readonly __vizeRawProps?: infer __R } }
          ? unknown extends __R
            ? $GeneratedStaticRawProps<C>
            : __R
          : $GeneratedStaticRawProps<C>
        : $WrapperAddedProps<
            C,
            C extends { new (): { readonly __vizeRawProps?: infer __R } }
              ? unknown extends __R
                ? $GeneratedStaticRawProps<C>
                : __R
              : $GeneratedStaticRawProps<C>
          >
    : $PublicProps<C>,
> = unknown extends __P ? Record<string, unknown> : __P;
export type { $ComponentRawProps };
