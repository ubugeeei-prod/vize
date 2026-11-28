import type {} from "./virtual-ts-globals.js" with { "resolution-mode": "import" };
import type {} from "./virtual-ts-patterns.js" with { "resolution-mode": "import" };
import type {} from "./virtual-ts-emit-overloads.js" with { "resolution-mode": "import" };
// Generated from the shared virtual TypeScript helpers. Do not edit.
// Template-ref helpers, hoisted-only and shared so each instantiation is cached once per program.
type $IsUnion<T, __U = T> = T extends unknown ? ([__U] extends [T] ? false : true) : false;
export type $WidenTemplateRef<T> =
  $IsAny<T> extends true
    ? T
    : $IsUnion<T> extends true
      ? T
      : T extends string
        ? string extends T
          ? string
          : T
        : T extends number
          ? number extends T
            ? number
            : T
          : T extends boolean
            ? boolean extends T
              ? boolean
              : T
            : T;
export type $TemplateRefUnwrap<T> = T extends { value: unknown }
  ? T extends import("vue").Ref
    ? $WidenTemplateRef<T["value"]>
    : T
  : T;
export type $TemplateRefUnwrapNarrowed<T> = [T] extends [import("vue").Ref]
  ? $TemplateRefUnwrap<T>
  : [Extract<T, import("vue").Ref>] extends [never]
    ? $TemplateRefUnwrap<T>
    : (NonNullable<T> & import("vue").Ref<unknown> & { value: $TemplateRefUnwrap<T> })["value"];
import type * as __vizeRef from "./virtual-ts-refs.js" with { "resolution-mode": "import" };
export type $DomElement<T extends string, S extends boolean = false> = __vizeRef.$DomElement<T, S>;
export type $TemplateComponentRef<C> = __vizeRef.$TemplateComponentRef<C>;
export type $RefInstanceFactory<C> = __vizeRef.$RefInstanceFactory<C>;
export type $TemplateRefInstance<T, K extends keyof T, C> = __vizeRef.$TemplateRefInstance<T, K, C>;
import type * as __vizeSlotTypes from "./virtual-ts-slots.js" with { "resolution-mode": "import" };
export type $SlotHostSlots<C> = __vizeSlotTypes.$SlotHostSlots<C>;
declare function __vizeFunctionalSlots<P, C, R>(
  component: (props: P, context: C, ...args: any[]) => R,
): (
  props: P,
) => "__ctx" extends keyof R
  ? NonNullable<R["__ctx"]> extends { slots: infer S }
    ? S
    : any
  : NonNullable<C> extends { slots: infer S }
    ? S
    : any;
type $NativeSlotsFactory<C> = __vizeSlotTypes.$NativeSlotsFactory<C>;
export type $SlotsFactory<C> = __vizeSlotTypes.$SlotsFactory<C>;
type $HasSlotResolver<C> = __vizeSlotTypes.$HasSlotResolver<C>;
type $DirectSlotConstructor<C> = __vizeSlotTypes.$DirectSlotConstructor<C>;
export type $SlotConstructor<C> = __vizeSlotTypes.$SlotConstructor<C>;
type $SlotConstructorArgumentLists<C> = __vizeSlotTypes.$SlotConstructorArgumentLists<C>;
type $SlotConstructorHasArguments<C> = __vizeSlotTypes.$SlotConstructorHasArguments<C>;
export type $SlotConstructorWithoutArguments<C> =
  __vizeSlotTypes.$SlotConstructorWithoutArguments<C>;
export type $SlotConstructorWithArguments<C> = __vizeSlotTypes.$SlotConstructorWithArguments<C>;
export type $SlotConstructorArgs<C> = __vizeSlotTypes.$SlotConstructorArgs<C>;
export type $SlotConstructorInstance<C, Z, P> = __vizeSlotTypes.$SlotConstructorInstance<C, Z, P>;
export type $SlotHostSelector<C> = __vizeSlotTypes.$SlotHostSelector<C>;

// @ts-ignore A missing provider keeps its framework error-any fallback.
type $SilentAny = {}["__vizeSilentAny"];
export type $RegisteredSlotProvider<
  G,
  K extends string | number | symbol,
  F extends string | number | symbol = K,
  L extends string | number | symbol = F,
> =
  $IsAny<G> extends true
    ? $SilentAny
    : K extends keyof G
      ? G[K]
      : F extends keyof G
        ? G[F]
        : L extends keyof G
          ? G[L]
          : $SilentAny;
type $SlotCallbackProps<F> = F extends (props: infer P, ...args: any[]) => any ? P : never;
type $NamedSlotPayload<S, N> = [
  S extends unknown ? (N extends keyof S ? $SlotCallbackProps<S[N]> : never) : never,
] extends [never]
  ? any
  : S extends unknown
    ? N extends keyof S
      ? $SlotCallbackProps<S[N]>
      : never
    : never;
export type $SlotPayload<S, N, C = $RegisteredSlotProvider<any, never>> =
  $IsAny<S> extends true
    ? $IsAny<C> extends true
      ? C
      : any
    : string extends N
      ? string extends keyof S
        ? $NamedSlotPayload<S, N>
        : any
      : $NamedSlotPayload<S, N>;

export type __EmitProps<T> = $ResolvedEmitProps<T>;

type $EmitRequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
type $EmitRequiredFields<T> = T extends unknown
  ? {} extends T
    ? Pick<T, never>
    : Pick<T, $EmitRequiredKeys<T>>
  : never;
type $EmitFiniteFields<T> = { [K in keyof T as {} extends Record<K, unknown> ? never : K]: T[K] };
type $EmitFallthrough<F> =
  $IsAny<F> extends true ? {} : [NonNullable<F>] extends [never] ? {} : NonNullable<F>;
export type $EmitOwnedKeys<C> = $ComponentOwnKeys<
  C extends { readonly __vizeRawProps?: infer P } ? P : {},
  C extends { readonly __vizeEmitProps?: infer E } ? E : {}
>;
type $EmitInput<P, F, O extends PropertyKey, A> = P extends unknown
  ? F extends unknown
    ? {
        [K in keyof A]: K extends O
          ? K extends keyof P
            ? P[K]
            : never
          : K extends keyof F
            ? F[K]
            : K extends keyof P
              ? P[K]
              : unknown;
      } & $EmitRequiredFields<P> &
        $EmitRequiredFields<Omit<$EmitFiniteFields<F>, O>>
    : never
  : never;
declare function __vizeConstructorEmitProps<P, E>(
  component: new (props: P, ...args: any[]) => { $emit: E },
): (props: P) => __EmitProps<E>;
export type $ConstructorEmitPropsFactory<F, O extends PropertyKey> = <P, E>(
  component: new (props: P, ...args: any[]) => { $emit: E },
) => <A>(props: $EmitInput<P, $EmitFallthrough<F>, O, A>) => __EmitProps<E>;
import type * as __vizeEmitTypes from "./virtual-ts-emits.js" with { "resolution-mode": "import" };
type $NativeEmitPropsFactory<C> = __vizeEmitTypes.$NativeEmitPropsFactory<C>;
export type $EmitPropsFactory<C> = __vizeEmitTypes.$EmitPropsFactory<C>;

// Component usage helpers shared by every generated module in a batch project.
export type IsAny<T> = $IsAny<T>;
export type ComponentGlobalHtmlAttrs = $ComponentGlobalHtmlAttrs;
export type $ComponentNavigationProps<P> =
  $IsAny<P> extends true ? Record<string, unknown> : unknown extends P ? {} : P;
export type $EmitListeners<C> = C extends { __vizeEmitProps?: infer __E }
  ? $IsAny<__E> extends true
    ? {}
    : NonNullable<__E>
  : {};
export type $IsGeneratedComponent<C> = C extends { readonly __vizeComponentMarker: true }
  ? true
  : false;
export type $HasFallthroughProps<C> =
  $IsGeneratedComponent<C> extends true
    ? C extends { readonly __vizeHasFallthroughProps: true }
      ? true
      : false
    : false;
export type $FallthroughProps<C> =
  $HasFallthroughProps<C> extends true
    ? C extends { readonly __vizeFallthroughProps?: infer __F }
      ? $IsAny<__F> extends true
        ? {}
        : NonNullable<__F>
      : {}
    : {};
export type $RequiredFallthroughProps<C, __F = $FallthroughProps<C>, __K = $RequiredKeys<__F>> = [
  __K,
] extends [never]
  ? {}
  : { [K in keyof __F as K extends __K ? K : never]: __F[K] };
type $ComponentCheckProps<P, T> = { readonly [K in keyof P]: P[K] } & T;
type $PublicProps<C> = C extends abstract new (...args: any[]) => infer __I
  ? $IsAny<__I> extends true
    ? Record<string, unknown>
    : __I extends { $props: infer __P }
      ? __P
      : {}
  : C extends (props: infer __P, ...args: any[]) => any
    ? __P
    : {};
type $InstanceRawProps<C> = C extends { new (): { readonly __vizeRawProps?: infer __P } }
  ? $IsAny<__P> extends true
    ? $PublicProps<C>
    : __P
  : $PublicProps<C>;
type $StaticRawProps<C> = C extends { readonly __vizeRawProps?: infer __P }
  ? $IsAny<__P> extends true
    ? $PublicProps<C>
    : __P
  : $PublicProps<C>;
type $HasInstanceRawProps<C> =
  $IsGeneratedComponent<C> extends true
    ? C extends { new (): { readonly __vizeRawProps?: infer __P } }
      ? $IsAny<__P> extends true
        ? false
        : true
      : false
    : false;
type $HasStaticRawProps<C> =
  $IsGeneratedComponent<C> extends true
    ? C extends { readonly __vizeRawProps?: infer __P }
      ? $IsAny<__P> extends true
        ? false
        : true
      : false
    : false;
export type $ComponentRawProps<
  C,
  __P = $HasInstanceRawProps<C> extends true
    ? $InstanceRawProps<C>
    : $HasStaticRawProps<C> extends true
      ? $StaticRawProps<C>
      : $PublicProps<C>,
> = unknown extends __P ? Record<string, unknown> : __P;
type $HasRawProps<C> = $HasInstanceRawProps<C> extends true ? true : $HasStaticRawProps<C>;
export type $FallthroughValue<C, K extends PropertyKey> =
  $HasFallthroughProps<C> extends true
    ? C extends { readonly __vizeFallthroughProps?: infer __F }
      ? $IsAny<__F> extends true
        ? unknown
        : $PropValue<NonNullable<__F>, K, unknown>
      : unknown
    : unknown;
type $EventName<K extends string> = K extends `on${infer E}`
  ? Uncapitalize<E> | $KebabCase<Uncapitalize<E>>
  : never;
type $KebabEventAliases<E> = {
  [K in keyof E & string as $KebabCase<K> extends K ? never : $KebabCase<K>]: E[K];
};
export type $ComponentEvents<C> = C extends {
  __vizeRawEmits?: infer __R;
  __vizeEventMap?: infer __E;
}
  ? [keyof NonNullable<__R>] extends [never]
    ? NonNullable<__E>
    : NonNullable<__R> & $KebabEventAliases<NonNullable<__R>>
  : {
      [
        K in keyof (C extends { new (...args: any[]): { $props: infer __P } }
          ? __P
          : C extends (props: infer __P, ...args: any[]) => any
            ? __P
            : {}) &
          string as $EventName<K>
      ]: (C extends { new (...args: any[]): { $props: infer __P } }
        ? __P
        : C extends (props: infer __P, ...args: any[]) => any
          ? __P
          : {})[K];
    };
export type $IsLibraryGenericExport<C> = C extends
  | { __vizeCheck: any }
  | { readonly __vizeComponentMarker: true }
  ? false
  : C extends (...args: any[]) => infer __R
    ? 0 extends 1 & __R
      ? false
      : "__ctx" extends keyof __R
        ? true
        : false
    : false;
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
type $AdditionalComponentProps<
  C,
  P,
  K,
  U = [K] extends [never] ? never : $ComponentPublicOverloads<C>,
> = [K] extends [never] ? P : P & Pick<U, Extract<K, keyof U>>;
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
export type $ComponentUsageProps<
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
export type $UsageProps<C> =
  NoInfer<C> extends { __vizeCheck: infer __F }
    ? $IsAny<__F> extends true
      ? $ComponentUsageProps<C>
      : Record<string, unknown>
    : $ComponentUsageProps<C>;

export type $UsageRequiredFallthrough<C> =
  $FallthroughSourceAdmitsEmpty<C> extends true
    ? {}
    : $FallthroughProps<C> extends infer __F
      ? [__F extends unknown ? ({} extends __F ? never : __F) : never] extends [never]
        ? $RequiredFallthroughProps<C, __F, never>
        : $RequiredFallthroughProps<C, __F>
      : never;
export type $UsageNativeFallthroughBox<C> =
  NoInfer<C> extends {
    readonly __vizeNativeFallthroughRoot: true;
    readonly __vizeFallthroughProps?: infer __F;
  }
    ? "__vizeEmitProps" extends keyof {
        [__K in keyof (C & {}) as string extends __K ? never : __K]: unknown;
      }
      ? $IsAny<__F> extends true
        ? []
        : [__F]
      : []
    : [];
export type $PropChecker<C, P, T> =
  $IsAny<C> extends true
    ? (props: { readonly [K in keyof P]: P[K] } & Record<string, unknown>) => void
    : C extends { __vizeCheck: infer __F }
      ? $IsAny<__F> extends true
        ? (props: $ComponentCheckProps<P, T>) => void
        : unknown extends __F
          ? (props: $ComponentCheckProps<P, T>) => void
          : __F extends (...args: any[]) => any
            ? __F
            : (props: $ComponentCheckProps<P, T>) => void
      : $IsLibraryGenericExport<C> extends true
        ? [$LiteralKeys<T>] extends [never]
          ? C | ((props: T) => void)
          : C
        : (props: $ComponentCheckProps<P, T>) => void;
export type $PropValue<
  P,
  K extends PropertyKey,
  F = unknown,
  __V = P extends unknown ? (K extends keyof P ? P[K] : never) : never,
> = [__V] extends [never] ? F : __V;
export type $PropValueOr<
  P,
  K extends PropertyKey,
  C,
  FK extends PropertyKey = K,
  __V = P extends unknown ? (K extends keyof P ? P[K] : never) : never,
> = [__V] extends [never] ? $FallthroughValue<C, FK> : __V;
export type $ClosedEmitFactory<E> = (component: unknown) => (props: any) => __EmitProps<E>;
export type $EmitGateResolver<L, C> = [L] extends [true]
  ? (component: C) => C
  : $ClosedEmit<C> extends [infer E]
    ? $ClosedEmitFactory<E>
    : $EmitPropsFactory<C>;
type $InvalidFallthroughSpreadKeys<P, F, A> = {
  [K in keyof A]-?: K extends keyof P | keyof $KebabProps<P>
    ? never
    : K extends keyof F
      ? $IsAny<A[K]> extends true
        ? never
        : A[K] extends F[K]
          ? never
          : K extends "id"
            ? A[K] extends string | number
              ? never
              : K
            : K
      : never;
}[keyof A];
type $FallthroughSpreadGuard<
  C,
  P,
  A,
  __K = $InvalidFallthroughSpreadKeys<P, $FallthroughProps<C>, A>,
> = [__K] extends [never] ? unknown : { readonly __vizeInvalidFallthroughSpreadValues: __K };
export type $FallthroughSpreadChecker<C, P> = <A>(
  props: A & $FallthroughSpreadGuard<C, P, NoInfer<A>>,
) => A;
export type $CallableProp<T> =
  $IsAny<T> extends true ? T : unknown extends T ? (...args: any[]) => any : T;
export type $PropsResolver<C> = C extends { __vizeResolveProps?: infer __F }
  ? __F extends (...args: any[]) => any
    ? __F
    : (props: any) => {}
  : $IsLibraryGenericExport<C> extends true
    ? C
    : (props: any) => {};
export type $ResolvedContextProps = <R>(
  resolved: R,
) => R extends { __ctx?: infer __X }
  ? NonNullable<__X> extends { props: infer __P }
    ? __P
    : R
  : R;
export type $PropsSelector<R> = <A extends Partial<R> & Record<string, unknown>>(props: A) => A;
type $MissingProp = { readonly __vizeMissingProp: unique symbol };
type $ResolvedPropEntry<R, K extends PropertyKey> = R extends unknown
  ? K extends keyof R
    ? { value: R[K] }
    : $MissingProp
  : never;
type $SelectedProps<R, A> = R extends unknown ? (A extends Partial<R> ? R : never) : never;
export type $ResolvedProp<
  R,
  A,
  K extends PropertyKey,
  F,
  __S = $SelectedProps<R, A>,
  __E = $ResolvedPropEntry<__S, K>,
  __A = $ResolvedPropEntry<R, K>,
  __P = Extract<__E, { value: unknown }>,
> = [__S] extends [never]
  ? F
  : [__P] extends [never]
    ? [Extract<__A, { value: unknown }>] extends [never]
      ? F
      : never
    : __P extends { value: infer V }
      ? V
      : never;
export type $ComponentRefCallback = (ref: any, refs: Record<string, any>) => void;
export type $StructuralSlots<C> = C extends { readonly __vizeSlots?: infer __S }
  ? NonNullable<__S>
  : any;
type $EmptyVueNavigationSlots<C> =
  | "__isFragment"
  | "__isTeleport"
  | "__isSuspense"
  | "slots" extends keyof C
  ? $IsAny<C[Extract<"__isFragment" | "__isTeleport" | "__isSuspense", keyof C>]> extends true
    ? any
    : [NonNullable<C[Extract<"__isFragment" | "__isTeleport" | "__isSuspense", keyof C>]>] extends [
          never,
        ]
      ? C extends { slots?: infer __S }
        ? $IsAny<__S> extends true
          ? any
          : unknown extends __S
            ? any
            : [keyof NonNullable<__S>] extends [never]
              ? C extends { setup?: (props: infer __P, ...args: any[]) => any }
                ? string extends keyof __P
                  ? any
                  : {}
                : {}
              : any
        : any
      : any
  : any;
type $NativeNavigationSlots<C> = C extends new (...args: any[]) => { $slots: any }
  ? $IsAny<InstanceType<C>> extends true
    ? $EmptyVueNavigationSlots<C>
    : $IsAny<InstanceType<C>["$slots"]> extends true
      ? any
      : unknown extends InstanceType<C>["$slots"]
        ? any
        : InstanceType<C>["$slots"]
  : any;
export type $NavigationSlots<C> =
  $IsAny<C> extends true
    ? any
    : C extends { readonly __vizeSlots?: infer __S }
      ? $IsAny<__S> extends true
        ? __S
        : unknown extends __S
          ? [keyof NonNullable<__S>] extends [never]
            ? $NativeNavigationSlots<C>
            : NonNullable<__S>
          : NonNullable<__S>
      : $NativeNavigationSlots<C>;
type $RequiredSlotKeys<__S> = {
  [__K in keyof __S]-?: undefined extends __S[__K] ? never : __K;
}[keyof __S];
type $MissingRequiredSlots<__S, __P> = Exclude<$RequiredSlotKeys<__S>, keyof __P>;
export type $RequiredSlots<__S, __P> =
  $IsAny<__S> extends true
    ? {}
    : string extends keyof __S
      ? {}
      : [keyof __S] extends [never]
        ? {}
        : [$MissingRequiredSlots<__S, __P>] extends [never]
          ? {}
          : { readonly __vizeMissingSlots: $MissingRequiredSlots<__S, __P> };
export type $SlotChildren<__S, __K extends PropertyKey> =
  $IsAny<__S> extends true
    ? any
    : string extends keyof __S
      ? any
      : __K extends keyof __S
        ? ReturnType<Extract<NonNullable<__S[__K]>, (...args: any[]) => any>>
        : any;
export type $ProvidedSlotChildren<__T extends unknown[]> = __T extends [infer __Only]
  ? __Only | __T
  : __T;

import type * as __vizeListenerTypes from "./virtual-ts-listeners.js" with {
  "resolution-mode": "import",
};
export type $ListenerArgs<
  __P,
  __K extends string | number | symbol,
  __Raw extends string | number | symbol = never,
> = __vizeListenerTypes.$ListenerArgs<__P, __K, __Raw>;
export type $ListenerContract<
  __L,
  __PB,
  __EB,
  __FB,
  __K extends string | number | symbol,
  __Raw extends string | number | symbol,
  __Inferred,
  __Loose,
> = __vizeListenerTypes.$ListenerContract<__L, __PB, __EB, __FB, __K, __Raw, __Inferred, __Loose>;
export type $ClosedEmit<C, A = C> = __vizeListenerTypes.$ClosedEmit<C, A>;
export type $UsageLibrary<C> = __vizeListenerTypes.$UsageLibrary<C>;
export type $UsagePropsBox<C> = __vizeListenerTypes.$UsagePropsBox<C>;
export type $UsageEmitPropsBox<C> = __vizeListenerTypes.$UsageEmitPropsBox<C>;
export type $FallthroughSourceAdmitsEmpty<C> = __vizeListenerTypes.$FallthroughSourceAdmitsEmpty<C>;
export type $EmitGateInput<L, C, F> = __vizeListenerTypes.$EmitGateInput<L, C, F>;
