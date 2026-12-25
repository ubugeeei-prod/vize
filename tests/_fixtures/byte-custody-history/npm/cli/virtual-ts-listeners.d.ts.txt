// Generated from the canonical listener argument relations. Do not edit.

type $ListenerMissing<__P, __Raw extends string | number | symbol> = [__Raw] extends [never]
  ? unknown[]
  : __P extends { [__K in __Raw]?: (...args: infer __A) => any }
    ? __A
    : unknown[];
export type $ListenerArgs<
  __P,
  __K extends string | number | symbol,
  __Raw extends string | number | symbol = never,
> = __P extends { [__Q in __K]?: (...args: infer __A) => any }
  ? __A
  : __P extends { [__Q in __K]?: infer __H }
    ? [Extract<NonNullable<__H>, (...args: any) => any>] extends [never]
      ? $ListenerMissing<__P, __Raw>
      : Extract<NonNullable<__H>, (...args: any) => any> extends (...args: infer __A) => any
        ? __A
        : $ListenerMissing<__P, __Raw>
    : $ListenerMissing<__P, __Raw>;
type $ListenerPropArgs<
  __L,
  __PB,
  __K extends string | number | symbol,
  __Raw extends string | number | symbol,
> = [__L] extends [true]
  ? unknown[]
  : __PB extends [infer __P]
    ? $ListenerArgs<__P, __K, __Raw>
    : unknown[];
type $ListenerFallthroughArgs<
  __FB,
  __K extends string | number | symbol,
  __Raw extends string | number | symbol,
> = __FB extends [infer __F]
  ? NonNullable<__F> extends infer __P
    ? $ListenerArgs<__P, __K, __Raw> extends infer __A extends unknown[]
      ? __A extends []
        ? unknown[]
        : __A
      : unknown[]
    : unknown[]
  : unknown[];
type $ListenerStaticArgs<__EB, __K extends string | number | symbol> = __EB extends [infer __EP]
  ? __EP extends { [__Q in __K]?: (...args: infer __A) => any }
    ? __A
    : unknown[]
  : unknown[];
type $ListenerPayload<__Prop, __Static, __Unresolved, __Inferred, __Loose> = [__Loose] extends [
  true,
]
  ? unknown[]
  : unknown[] extends __Inferred
    ? unknown[] extends __Prop
      ? unknown[] extends __Static
        ? __Unresolved
        : __Static
      : __Prop
    : __Inferred;
type $ListenerEvent<__Args> = [__Args] extends [infer __A extends unknown[]]
  ? [__A] extends [[]]
    ? any
    : unknown[] extends __A
      ? any
      : __A[0]
  : never;
type $ListenerFallthroughReturn<__FB, __K extends string | number | symbol> = __FB extends [
  infer __F,
]
  ? NonNullable<__F> extends { [__Q in __K]?: infer __H }
    ? Extract<NonNullable<__H>, (...args: any[]) => any> extends (...args: any[]) => infer __R
      ? __R
      : any
    : any
  : any;
type $ListenerReturn<
  __Prop,
  __PB,
  __Unresolved,
  __K extends string | number | symbol,
> = unknown[] extends __Prop
  ? __Unresolved
  : __PB extends [infer __P]
    ? __P extends { [__Q in __K]?: (...args: any[]) => infer __R }
      ? __R
      : any
    : any;
type $ListenerArrays<__PB, __K extends string | number | symbol> = __PB extends [infer __P]
  ? 0 extends 1 & __P
    ? never
    : __P extends { [__Q in __K]?: infer __H }
      ? Extract<NonNullable<__H>, readonly unknown[]>
      : never
  : never;
// An untyped listener whose key the resolved component's props lack has no contextual type, as in vue-tsc's props object literal.
type $ListenerOwner<__B, __K extends string | number | symbol> = __B extends [infer __P]
  ? [__P] extends [never]
    ? true
    : unknown extends __P
      ? true
      : __P extends unknown
        ? __K extends keyof __P
          ? true
          : false
        : never
  : false;
type $ListenerUntypedHandler<
  __A,
  __Prop,
  __L,
  __Loose,
  __PB,
  __K extends string | number | symbol,
> = unknown[] extends __A
  ? 0 extends 1 & __Prop[number & keyof __Prop]
    ? (...args: any[]) => any
    : [__L, __Loose] extends [false, false]
      ? [__PB] extends [[unknown]]
        ? true extends $ListenerOwner<__PB, __K>
          ? (...args: any[]) => any
          : unknown
        : (...args: any[]) => any
      : (...args: any[]) => any
  : never;
type $ListenerShape<
  __Args,
  __Return,
  __Arrays,
  __Untyped,
  __Listener = unknown[] extends __Args
    ? (...args: any[]) => any
    : (...args: __Args extends unknown[] ? __Args : never) => __Return,
> = {
  event: $ListenerEvent<__Args>;
  listener: __Listener;
  handler: unknown[] extends __Args ? __Untyped : __Listener;
  looseHandler: unknown[] extends __Args ? unknown : __Listener;
  arrays: __Arrays;
};
type $ListenerContractOf<
  __L,
  __PB,
  __FB,
  __K extends string | number | symbol,
  __Raw extends string | number | symbol,
  __Prop,
  __Static,
  __Inferred,
  __Loose,
> = $ListenerShape<
  $ListenerPayload<
    __Prop,
    __Static,
    $ListenerFallthroughArgs<__FB, __K, __Raw>,
    __Inferred,
    __Loose
  >,
  $ListenerReturn<__Prop, __PB, $ListenerFallthroughReturn<__FB, __K>, __K>,
  $ListenerArrays<__PB, __K>,
  $ListenerUntypedHandler<
    $ListenerPayload<
      __Prop,
      __Static,
      $ListenerFallthroughArgs<__FB, __K, __Raw>,
      __Inferred,
      __Loose
    >,
    __Prop,
    __L,
    __Loose,
    __PB,
    __K | __Raw
  >
>;
export type $ListenerContract<
  __L,
  __PB,
  __EB,
  __FB,
  __K extends string | number | symbol,
  __Raw extends string | number | symbol,
  __Inferred,
  __Loose,
> = $ListenerContractOf<
  __L,
  __PB,
  __FB,
  __K,
  __Raw,
  $ListenerPropArgs<__L, __PB, __K, __Raw>,
  $ListenerStaticArgs<__EB, __K>,
  __Inferred,
  __Loose
>;
export type $ClosedEmit<C, A = C> = [C] extends [never]
  ? false
  : 0 extends 1 & C
    ? false
    : [
          C extends { readonly __vizeComponentMarker: true }
            ? (<G>() => G extends C ? 1 : 2) extends <G>() => G extends A ? 1 : 2
              ? C extends { __vizeResolveEmitProps?: infer X }
                ? X extends (...args: any[]) => any
                  ? false
                  : true
                : C extends { __vizeResolveProps?: infer X }
                  ? X extends (...args: any[]) => any
                    ? false
                    : true
                  : true
              : false
            : false,
        ] extends [true]
      ? [C extends new (...args: any[]) => { $emit: infer E } ? E : never] extends [infer E]
        ? [E] extends [never]
          ? false
          : [E]
        : false
      : false;
// Per-usage listener boxes over `typeof Component`; `NoInfer<C>` keeps them non-distributive.
export type $UsageLibrary<C> =
  NoInfer<C> extends { __vizeCheck: any } | { readonly __vizeComponentMarker: true }
    ? false
    : NoInfer<C> extends (...args: any[]) => infer __R
      ? 0 extends 1 & __R
        ? false
        : "__ctx" extends keyof __R
          ? true
          : false
      : false;
export type $UsagePropsBox<C> =
  NoInfer<C> extends { new (...args: any[]): { $props: infer __P } }
    ? [__P]
    : NoInfer<C> extends (props: infer __P, ...args: any[]) => any
      ? [__P]
      : [];
export type $UsageEmitPropsBox<C> =
  NoInfer<C> extends { __vizeEmitProps?: infer __EP } ? [__EP] : [];
// A component whose raw fallthrough source admits `{}` has no required fallthrough key: removing owned keys adds none.
type $FallthroughSourceMember<C> = C extends {
  readonly __vizeHasFallthroughProps: true;
  readonly __vizeFallthroughSource?: infer __S;
}
  ? unknown extends __S
    ? false
    : [
          NonNullable<__S> extends infer __N
            ? __N extends unknown
              ? {} extends __N
                ? never
                : __N
              : never
            : never,
        ] extends [never]
      ? true
      : false
  : false;
export type $FallthroughSourceAdmitsEmpty<C> = [C] extends [never]
  ? false
  : [$FallthroughSourceMember<C>] extends [true]
    ? true
    : false;
// The per-module emit gate input, shared so each component resolves it once per program.
type $EmitGateNativeInput<C> = C extends new (...args: any[]) => any
  ? C extends { readonly __vizeComponentMarker: true }
    ? false
    : true
  : false;
type $EmitGateInputOf<L, C, F, R = F extends (...args: any) => infer T ? T : any, U = R> = [
  L,
] extends [true]
  ? F
  : $ClosedEmit<C> extends [unknown]
    ? F
    : true extends (
          0 extends 1 & C
            ? false
            : C extends { __vizeResolveEmitProps?: infer X }
              ? X extends (...args: any[]) => any
                ? true
                : $EmitGateNativeInput<C>
              : C extends { __vizeResolveProps?: infer X }
                ? X extends (...args: any[]) => any
                  ? true
                  : $EmitGateNativeInput<C>
                : $EmitGateNativeInput<C>
        )
      ? F
      : [R] extends [never]
        ? F
        : [
              R extends unknown
                ? (<G>() => G extends R ? 1 : 2) extends <G>() => G extends U ? 1 : 2
                  ? true
                  : false
                : false,
            ] extends [true]
          ? (props: any) => R
          : F;
export type $EmitGateInput<L, C, F> = $EmitGateInputOf<L, C, F>;
