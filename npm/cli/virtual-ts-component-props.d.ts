// Generated from the canonical component-usage helpers. Do not edit.
import type { IsAny as $IsAny, $ComponentRawProps } from "./virtual-ts.js" with {
  "resolution-mode": "import",
};

// Per-usage aliases over `typeof Component`; `NoInfer<C>` and `keyof (C & {})` keep them non-distributive.
type $PublicInstanceProps<I> = $IsAny<I> extends true ? {} : I extends { $props: infer P } ? P : {};
type $ComponentPublicOverloads<C> = C extends {
  new (...args: any[]): infer A;
  new (...args: any[]): infer B;
  new (...args: any[]): infer D;
  new (...args: any[]): infer E;
}
  ? $PublicInstanceProps<A> &
      $PublicInstanceProps<B> &
      $PublicInstanceProps<D> &
      $PublicInstanceProps<E>
  : {};
type $FinitePropKeys<P> =
  $IsAny<P> extends true
    ? never
    : [P] extends [never]
      ? never
      : keyof { [K in keyof P as {} extends Record<K, unknown> ? never : K]: unknown };
type $StaticRawKeys<C> = C extends { readonly __vizeRawProps?: infer P }
  ? $FinitePropKeys<P>
  : never;
type $ComponentSourcePropKeys<C> =
  NoInfer<C> extends { readonly __vizeComponentSelf?: { readonly props: infer P } }
    ? unknown extends P
      ? $StaticRawKeys<C>
      : [P] extends [never]
        ? never
        : $SetupPropKeys<P>
    : $StaticRawKeys<C>;
type $SetupPropKeys<P> = P extends unknown ? keyof P : never;
type $AdditionalComponentProps<C, P, K, U = $ComponentPublicOverloads<C>> = [K] extends [never]
  ? P
  : P & Pick<U, Extract<K, keyof U>>;
type $ExpandedComponentUsageProps<C> =
  NoInfer<C> extends {
    readonly __vizeComponentMarker: true;
    setup?: {
      (this: void, props: infer A, ...args: any[]): any;
      (this: void, props: infer B, ...args: any[]): any;
      (this: void, props: infer D, ...args: any[]): any;
      (this: void, props: infer E, ...args: any[]): any;
    };
  }
    ? $IsAny<A | B | D | E> extends true
      ? $ComponentRawProps<C>
      : $AdditionalComponentProps<
          C,
          $ComponentRawProps<C>,
          Exclude<
            $SetupPropKeys<A> | $SetupPropKeys<B> | $SetupPropKeys<D> | $SetupPropKeys<E>,
            keyof $ComponentRawProps<C> | $ComponentSourcePropKeys<C>
          >
        >
    : $ComponentRawProps<C>;
type $ComponentUsageProps<
  C,
  __P = NoInfer<C> extends {
    readonly __vizeComponentMarker: true;
    readonly __vizeComponentSelf?: { (): infer S; readonly raw: infer P };
  }
    ? $IsAny<S> extends true
      ? $ExpandedComponentUsageProps<C>
      : unknown extends P
        ? $ExpandedComponentUsageProps<C>
        : (<T>() => T extends S ? 1 : 2) extends <T>() => T extends C ? 1 : 2
          ? P
          : $ExpandedComponentUsageProps<C>
    : $ExpandedComponentUsageProps<C>,
> = unknown extends __P ? Record<string, unknown> : __P;
export { $ComponentUsageProps };
