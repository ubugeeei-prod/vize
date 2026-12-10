// Shared ambient helpers for vize virtual TypeScript.
declare global {
  // Global script: one copy of these declarations per program replaces the
  // preamble previously embedded in every generated .vue.ts module.

  // Shared type helpers used by generated virtual modules
  type __EmitShape<T> = T extends (...args: any[]) => any
    ? T
    : T extends Record<string, any>
      ? {
          [K in keyof T]: T[K] extends (...args: infer A) => any
            ? A
            : T[K] extends any[]
              ? T[K]
              : any[];
        }
      : Record<string, any[]>;
  type __EmitArgs<T, K extends keyof T> = T[K] extends any[] ? T[K] : any[];
  type __EmitFn<
    T,
    __S = __EmitShape<T>,
    __K extends keyof __S & string = keyof __S & string,
    __U = { [K in __K]: (event: K, ...args: __EmitArgs<__S, K>) => void }[__K],
  > = __S extends (...args: any[]) => any
    ? __S
    : [__K] extends [never]
      ? (event: never, ...args: any[]) => void
      : (__U extends unknown ? (fn: __U) => void : never) extends (fn: infer __I) => void
        ? __I
        : never;
  // Keep this ABI block line-aligned with the canonical Rust declaration assets.
  // prettier-ignore
  type Ctx<Emits = {}, Slots = {}> = { emit: __EmitFn<Emits>; slots: Slots; attrs: Record<string, unknown>; };
  // prettier-ignore
  type $JsxKebabCase<S extends string> = S extends `${infer H}${infer T}` ? H extends Lowercase<H> ? `${H}${$JsxKebabCase<T>}` : `-${Lowercase<H>}${$JsxKebabCase<T>}` : S;
  // prettier-ignore
  type $JsxCamelCase<S extends string> = S extends `data-${string}` | `aria-${string}` ? S : S extends `${infer H}-${infer T}` ? `${H}${Capitalize<$JsxCamelCase<T>>}` : S;
  // prettier-ignore
  type $JsxRawPropKeys<R> = R extends unknown ? { [K in keyof R]-?: K extends string ? K | $JsxKebabCase<K> : K }[keyof R] : never;
  // prettier-ignore
  type $JsxCanonicalRawProps<R> = R extends unknown ? { [K in keyof R as K extends string ? $JsxCamelCase<K> : K]: R[K] } : never;
  type $JsxIsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : false;
  type $JsxUnionKeys<T> = T extends unknown ? keyof T : never;
  // prettier-ignore
  type $JsxUnionValue<T, K extends PropertyKey> = T extends unknown ? K extends keyof T ? T[K] : never : never;
  type $JsxLooseUnionProps<T> = { [K in $JsxUnionKeys<T>]?: $JsxUnionValue<T, K> };
  type $JsxNormalizeProps<T> = $JsxIsUnion<T> extends true ? $JsxLooseUnionProps<T> : T;
  // prettier-ignore
  type $JsxDomListenerProps = { [K in keyof GlobalEventHandlersEventMap as K extends string ? `on${Capitalize<K>}` : never]?: (event: GlobalEventHandlersEventMap[K]) => void };
  // prettier-ignore
  type $JsxFallthroughAttrs<Owned = {}> = { class?: unknown; style?: unknown } & { [K in `data-${string}`]?: unknown } & { [K in `aria-${string}`]?: unknown } & Omit<$JsxDomListenerProps, keyof Owned>;
  // prettier-ignore
  type $JsxSfcComponentProps<I> = I extends { $props: infer P } ? I extends { readonly __vizeRawProps?: infer R } ? Omit<P, $JsxRawPropKeys<R>> & $JsxCanonicalRawProps<R> & $JsxFallthroughAttrs<P> : $JsxCanonicalRawProps<P> & $JsxFallthroughAttrs<P> : any;
  // prettier-ignore
  type $JsxComponentProps<C> = C extends abstract new (...args: any[]) => infer I ? $JsxNormalizeProps<$JsxSfcComponentProps<I>> : C extends (props: infer P, ...args: any[]) => any ? $JsxNormalizeProps<$JsxCanonicalRawProps<P> & $JsxFallthroughAttrs<P>> : any;
  // prettier-ignore
  type $JsxSlotPayload<C, N extends string> = C extends abstract new (...args: any[]) => infer I ? I extends { $slots: infer S } ? N extends keyof S ? NonNullable<S[N]> extends (props: infer P, ...args: any[]) => any ? P : any : any : any : any;
  // prettier-ignore
  function __vize_jsx_component_spread__<O>(value: O): $JsxCanonicalRawProps<Omit<O, "key" | "ref">>;
  // prettier-ignore
  type $JsxComponentCall<C> = C extends abstract new (...args: any[]) => any ? (props: $JsxComponentProps<C>) => any : C extends (...args: any[]) => any ? C : (props: $JsxComponentProps<C>) => any;
  function __vize_jsx_component__<C>(component: C): $JsxComponentCall<C>;
  // prettier-ignore
  function __vize_jsx_component_slot__<C, N extends string>(component: C, name: N, render: (payload: $JsxSlotPayload<C, N>) => unknown): any;
  type __RuntimePropValue<T> = T extends (...args: any[]) => infer V
    ? V
    : T extends abstract new (...args: any[]) => infer V
      ? V
      : never;
  type __RuntimePropCtorInner<T> = T extends null | undefined
    ? never
    : T extends readonly (infer U)[]
      ? __RuntimePropCtorInner<U>
      : T extends { type: infer U }
        ? __RuntimePropCtorInner<U>
        : T extends StringConstructor
          ? string
          : T extends NumberConstructor
            ? number
            : T extends BooleanConstructor
              ? boolean
              : T extends ArrayConstructor
                ? unknown[]
                : T extends ObjectConstructor
                  ? Record<string, any>
                  : T extends DateConstructor
                    ? Date
                    : T extends FunctionConstructor
                      ? (...args: any[]) => any
                      : __RuntimePropValue<T>;
  type __RuntimePropCtor<T> = [__RuntimePropCtorInner<T>] extends [never]
    ? unknown
    : __RuntimePropCtorInner<T>;
  type __RuntimePropHasBoolean<T> = T extends BooleanConstructor
    ? true
    : T extends readonly (infer U)[]
      ? __RuntimePropHasBoolean<U>
      : T extends { type: infer U }
        ? __RuntimePropHasBoolean<U>
        : false;
  type __RuntimePropResolved<T> = T extends { required: true }
    ? true
    : T extends { default: any }
      ? true
      : __RuntimePropHasBoolean<T>;
  type __RuntimePropShape<T extends Record<string, any>> = {
    [K in keyof T]: __RuntimePropResolved<T[K]> extends true
      ? __RuntimePropCtor<T[K]>
      : __RuntimePropCtor<T[K]> | undefined;
  };
  type $IsAny<T> = 0 extends 1 & T ? true : false;
  type __LooseRequired<T> = { [P in keyof (T & Required<T>)]: T[P] };
  type $BooleanKey<T, K extends keyof T = keyof T> = K extends any
    ? [Exclude<T[K], undefined>] extends [never]
      ? never
      : [Exclude<T[K], undefined>] extends [boolean]
        ? K
        : never
    : never;
  type __DefineProps<T, __BKeys extends keyof T = $BooleanKey<T>> = Readonly<T> & {
    readonly [K in __BKeys]-?: boolean;
  };
  type $IfAny<T, Y, N> = 0 extends 1 & T ? Y : N;
  type $NotUndefined<T> = T extends undefined ? never : T;
  type $MappedOmit<T, K extends keyof any> = { [P in keyof T as P extends K ? never : P]: T[P] };
  type $DefaultNativeType = null | undefined | number | string | boolean | symbol | Function;
  type $InferDefault<P, T> = ((props: P) => T & {}) | (T extends $DefaultNativeType ? T : never);
  type __WithDefaultsArgs<T> = { [K in keyof T]?: $InferDefault<T, T[K]> };
  type __WithDefaultsResult<T, D, __BKeys extends keyof T = never> = T extends unknown
    ? Readonly<$MappedOmit<T, keyof D>> & {
        readonly [K in keyof D as K extends keyof T ? K : never]-?: K extends keyof T
          ? D[K] extends undefined
            ? $IfAny<D[K], $NotUndefined<T[K]>, T[K]>
            : $NotUndefined<T[K]>
          : never;
      } & {
        readonly [K in __BKeys]-?: K extends keyof D
          ? D[K] extends undefined
            ? boolean | undefined
            : boolean
          : boolean;
      }
    : never;
  type __Ref<T> = import("vue").Ref<T>;
  type __ShallowRef<T> = import("vue").ShallowRef<T>;
  type $KebabCase<S extends string, Acc extends string = ""> =
    S extends Lowercase<S>
      ? `${Acc}${S}`
      : S extends `${infer Head}${infer Tail}`
        ? Head extends Lowercase<Head>
          ? $KebabCase<Tail, `${Acc}${Head}`>
          : $KebabCase<Tail, `${Acc}-${Lowercase<Head>}`>
        : `${Acc}${S}`;
  type $KebabProps<T> = { [K in keyof T & string as $KebabCase<K>]: T[K] };
  type $RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
  type $DomListenerProps = {
    [K in keyof GlobalEventHandlersEventMap as K extends string ? `on${Capitalize<K>}` : never]?: (
      event: GlobalEventHandlersEventMap[K],
    ) => void;
  };
  type $FallthroughAttrs<Owned = {}> = { class?: unknown; style?: unknown } & {
    [K in `data-${string}` | `data${Capitalize<string>}`]?: unknown;
  } & { [K in `aria-${string}` | `aria${Capitalize<string>}`]?: unknown } & Omit<
      $DomListenerProps,
      keyof Owned
    >;
  // Match Vue's public prop contract, including runtime-core module augmentations.
  type $PublicComponentInputProps = import("vue").VNodeProps &
    import("vue").AllowedComponentProps &
    import("vue").ComponentCustomProps;
  type $ComponentMetadataKeys<T> =
    $IsAny<T> extends true ? never : T extends unknown ? keyof NonNullable<T> : never;
  type $ComponentOwnKeys<P = {}, E = {}> =
    | keyof $PublicComponentInputProps
    | $ComponentMetadataKeys<P>
    | $ComponentMetadataKeys<E>;
  type $UnownedComponentAttrs<F, P = {}, E = {}, __O = $ComponentOwnKeys<P, E>> =
    $IsAny<F> extends true
      ? F
      : unknown extends F
        ? F
        : F extends unknown
          ? F extends null | undefined
            ? F
            : { [K in keyof F as K extends __O ? never : K]: F[K] }
          : never;
  type $Prettify<T> = (T extends any
    ? { [K in keyof T]: T[K] }
    : { [K in keyof T as K]: T[K] }) & {};
  type $ComponentFallthroughSurface<C> = (C extends { new (...args: any[]): { $props: infer __P } }
    ? __P
    : C extends (props: infer __P, ...args: any[]) => any
      ? __P
      : Record<string, unknown>) &
    (C extends { readonly __vizeFallthroughProps?: infer __F }
      ? $IsAny<__F> extends true
        ? {}
        : NonNullable<__F>
      : {});
  type $ComponentFallthroughProps<C> = {
    [K in keyof $ComponentFallthroughSurface<C>]: $ComponentFallthroughSurface<C>[K];
  };
  type $ComponentInputProps<T, Declared = {}> = T extends unknown
    ? Partial<T> &
        Partial<$KebabProps<T>> &
        Declared &
        $FallthroughAttrs<T & Declared> &
        $PublicComponentInputProps
    : never;
  // prettier-ignore
  type $MissingRequiredInputKeys<T, A, K = $RequiredKeys<T>> = K extends string ? K extends keyof A ? never : $KebabCase<K> extends keyof A ? never : K : never;
  // prettier-ignore
  type $IsPropKeyUnion<T, U = T> = T extends unknown ? U extends T ? false : true : false;
  type $ExtraInputKeys<_T, _Declared, Authored, Allowed> = Exclude<keyof Authored, keyof Allowed>;
  type $ComponentMissingInputGuard<T, Authored> = T extends unknown
    ? [$MissingRequiredInputKeys<T, Authored>] extends [never]
      ? {}
      : {
          readonly __vizeInvalidComponentProps: {
            readonly missing: $MissingRequiredInputKeys<T, Authored>;
            readonly extra: never;
          };
        }
    : never;
  // prettier-ignore
  type $ComponentInputGuardFor<T, D, A, B, M = $MissingRequiredInputKeys<T, A>, X = $ExtraInputKeys<T, D, A, B>> = [M | X] extends [never] ? {} : { readonly __vizeInvalidComponentProps: { readonly missing: M; readonly extra: X; } };
  // prettier-ignore
  type $ComponentInputFor<T, D, A, B> = B & $ComponentInputGuardFor<T, D, A, B>;
  type $ComponentInput<T, Declared, Authored> =
    $UsePublicInstance<Authored> extends true
      ? $ComponentInputProps<T, Declared>
      : T extends unknown
        ? $ComponentInputFor<T, Declared, Authored, $ComponentInputProps<T, Declared>>
        : never;
  type $AuthoredKeyWitness<T> = { [K in keyof T]: unknown };
  // prettier-ignore
  type $JsxWeakKeys<T, A, K = $RequiredKeys<T>> = K extends string ? A extends { [P in K]: unknown } ? never : A extends { [P in $KebabCase<K>]: unknown } ? never : K : never;
  // prettier-ignore
  type $IsUnit<T> = [T] extends [string | number | bigint | boolean | symbol | null | undefined] ? [Extract<string | number | bigint | symbol, T>] extends [never] ? true : false : false;
  // prettier-ignore
  type $JsxDiscriminants<T, K = keyof T> = K extends keyof T ? true extends $IsPropKeyUnion<T extends unknown ? [T[K]] : never> ? true extends (T extends unknown ? $IsUnit<T[K]> : never) ? K : never : never : never;
  // prettier-ignore
  type $JsxStrict<T> = string extends (T extends unknown ? keyof T : never) ? unknown : [$JsxDiscriminants<T>] extends [never] ? never : unknown;
  // prettier-ignore
  type $JsxMatches<T, S, K> = K extends keyof S ? [Extract<S[K], T[K & keyof T]>] extends [never] ? false : true : true;
  // prettier-ignore
  type $JsxMatching<T, U, S, K = $JsxDiscriminants<U>> = unknown extends S ? never : [K] extends [never] ? never : false extends $JsxMatches<T, S, K> ? never : U extends unknown ? false extends $JsxMatches<U, S, K> ? never : U & $KebabProps<U> : never;
  // prettier-ignore
  type $JsxMemberKeys<V> = V extends unknown ? keyof V : never;
  // prettier-ignore
  type $JsxExtraProps<X, V> = { [P in X & string]?: (V extends unknown ? P extends keyof V ? V[P] : never : never) | undefined };
  // prettier-ignore
  type $JsxPropValues<T, A> = keyof $KebabProps<T> extends keyof T ? T : [Extract<keyof A, `${string}-${string}`>] extends [never] ? T : { [P in keyof T as P extends string ? $KebabCase<P> extends P ? P : A extends { [Q in $KebabCase<P>]: unknown } ? never : P : P]: T[P] };
  // prettier-ignore
  type $ComponentInputGuard<T, D, A, U, S, X = Exclude<keyof A, keyof $ComponentInputProps<T, D>>, N = Exclude<$RequiredKeys<T>, keyof A>, M = $MissingRequiredInputKeys<T, A, N>> = [M] extends [never] ? [X extends $JsxStrict<U> ? X : never] extends [never] ? [X | N] extends [never] ? $JsxPropValues<T, A> : $JsxExtraProps<X, U extends unknown ? U & $KebabProps<U> : never> & ([N] extends [never] ? $JsxPropValues<T, A> : Pick<$JsxPropValues<T, A>, ($JsxWeakKeys<T, A, N> | keyof A) & keyof $JsxPropValues<T, A>>) : [Exclude<X, $JsxMemberKeys<$JsxMatching<T, U, S>>>] extends [never] ? $JsxExtraProps<X, $JsxMatching<T, U, S>> & ([N] extends [never] ? $JsxPropValues<T, A> : Pick<$JsxPropValues<T, A>, ($JsxWeakKeys<T, A, N> | keyof A) & keyof $JsxPropValues<T, A>>) : { readonly __vizeInvalidComponentProps: { readonly missing: M; readonly extra: X; } } : { readonly __vizeInvalidComponentProps: { readonly missing: M; readonly extra: X; } };
  // prettier-ignore
  type $ComponentInstanceFor<I, O, B, T, Declared, Authored, Jsx, Src = unknown, U = T> = $IsAny<Authored> extends true ? I : $IsUnknown<Authored> extends true ? $UsePublicInstance<Jsx> extends true ? I : $ReplaceComponentProps<O, keyof Src extends keyof any ? (Pick<$AuthoredKeyWitness<Jsx>, keyof Jsx & ($IsAny<Declared & $PublicComponentInputProps> extends true ? never : T extends unknown ? keyof $ComponentInputProps<T, Declared> : never)> & (T extends unknown ? $ComponentInputProps<T, Declared> & { [K in 0 as Jsx extends 0 ? 0 : 0]: $ComponentInputGuard<T, Declared, Jsx, U, Src> }[0] : never)) | (true extends $IsPropKeyUnion<Src> ? T extends unknown ? $ComponentInputProps<T, Declared> & T : never : never) : Src> & B : $ReplaceComponentProps<O, $ComponentInputProps<T, Declared> & $ComponentMissingInputGuard<T, Authored>> & B;
  type $IsUnknown<T> = unknown extends T ? ([keyof T] extends [never] ? true : false) : false;
  type $UsePublicInstance<T> = $IsAny<T> extends true ? true : $IsUnknown<T>;
  type $LiteralKeys<T> = keyof {
    [
      K in keyof T as K extends string
        ? string extends K
          ? never
          : K extends `$${infer R}`
            ? string extends R
              ? never
              : K
            : K
        : number extends K
          ? never
          : symbol extends K
            ? never
            : K
    ]: unknown;
  };
  type $PatternSafeOmit<
    T,
    K extends PropertyKey,
    B = Omit<T, K>,
    L extends PropertyKey = $LiteralKeys<T>,
  > = B & Pick<T, Extract<Exclude<L, K>, keyof T>>;
  type $ReplaceComponentProps<T, P> = $PatternSafeOmit<T, "$props"> & { $props: P };
  type $PublicEmit<
    T,
    S = __EmitShape<T>,
    K extends keyof S & string = keyof S & string,
  > = S extends (...args: any[]) => any
    ? S
    : [K] extends [never]
      ? (event: string, ...args: any[]) => void
      : __EmitFn<T>;
  type $PublicSlots<T> = [keyof T] extends [never]
    ? import("vue").ComponentPublicInstance["$slots"]
    : T;
  type $ComponentPublicBase<
    // @ts-ignore TS2694/TS2307: a `vue` without `ComponentPublicInstance` must degrade component public extras to unchecked, never error.
    I = import("vue").ComponentPublicInstance,
    // @ts-ignore TS2694/TS2307: a `vue` without `ComponentCustomProperties` must degrade component public extras to unchecked, never error.
    C = import("vue").ComponentCustomProperties,
  > = $PatternSafeOmit<
    I,
    "$props" | "$emit" | "$slots",
    symbol extends keyof C ? {} : C,
    | "$"
    | "$data"
    | "$attrs"
    | "$refs"
    | "$root"
    | "$parent"
    | "$host"
    | "$el"
    | "$options"
    | "$forceUpdate"
    | "$nextTick"
    | "$watch"
  >;
  // @ts-ignore TS2694/TS2307: a `vue` without `NativeElements` must degrade native prop checks to unchecked, never error. See virtual_ts/expressions/native_props.rs.
  type $NativeElements = import("vue").NativeElements;
  type $NativeElement<Tag extends PropertyKey> = Tag extends keyof $NativeElements
    ? $NativeElements[Tag]
    : unknown;
  type $NativeElementProp<Element, Prop extends PropertyKey> = Prop extends keyof Element
    ? Element[Prop]
    : unknown;
  type $DomElementProp<Map, Tag extends PropertyKey, Prop extends PropertyKey> = [Map] extends [
    { [K in Tag]: infer __Element },
  ]
    ? Prop extends keyof __Element
      ? __Element[Prop]
      : unknown
    : unknown;
  function __vizeNativeElementProp<
    __Tag extends PropertyKey,
    __Prop extends PropertyKey,
    __Map = never,
  >(
    value: $NativeElementProp<$NativeElement<__Tag>, __Prop>,
    __dom?: $DomElementProp<__Map, __Tag, __Prop>,
  ): void;
  type $ComponentAttrCamel<S extends string> = S extends `${infer __H}-${infer __T}`
    ? `${__H}${Capitalize<$ComponentAttrCamel<__T>>}`
    : S;
  type $ComponentNativeElementNames = Extract<keyof $NativeElements, string>;
  type $ComponentNativeAttrNames = {
    [K in $ComponentNativeElementNames]: keyof $NativeElements[K] & string;
  }[$ComponentNativeElementNames];
  type $ComponentGlobalHtmlAttrs =
    $IsAny<$NativeElements> extends true
      ? {}
      : {
          [
            K in $ComponentNativeAttrNames as K | $ComponentAttrCamel<K & `${string}-${string}`>
          ]?: unknown;
        } & {
          [K in `data-${string}` | `data${Capitalize<string>}`]?: unknown;
        };
  function __vizeComponentGlobalHtmlAttrs(value: $ComponentGlobalHtmlAttrs): void;
  // The key witness of a generic export's fallthrough surface, computed once
  // per surface; the tuple element carries no alias name for diagnostics.
  type $FallthroughKeyWitness<F> = [{ [K in keyof F as string extends K ? never : K]?: unknown }];
  // Share the listener-name witness while preserving the event map's common
  // keys for union components, before camel-casing their names.
  type $ComponentListenerKeyMap<E> = keyof E extends infer __K
    ? { [K in __K & string as `on${Capitalize<$ComponentAttrCamel<K>>}`]?: unknown }
    : never;
  // Declared fallthrough keys of a component no native HTML attribute covers;
  // one instantiation per fallthrough surface serves every usage. A surface
  // whose keys are all native attributes (every native root) has none to walk.
  type $ExtraFallthroughKeysOf<F> = [keyof F] extends [keyof $ComponentGlobalHtmlAttrs]
    ? never
    : string extends keyof F
      ? Exclude<
          keyof { [K in keyof F as string extends K ? never : K]: unknown },
          keyof $ComponentGlobalHtmlAttrs
        >
      : Exclude<keyof F, keyof $ComponentGlobalHtmlAttrs>;
  function __vForList<const T>(
    source: T,
  ): T extends number
    ? [item: number, key: number][]
    : T extends string
      ? [item: string, key: number][]
      : T extends readonly any[]
        ? (T extends readonly (infer U)[] ? [item: U, key: number] : never)[]
        : T extends Iterable<any>
          ? (T extends Iterable<infer U> ? [item: U, key: number] : never)[]
          : [
              item: T[keyof T],
              key: keyof T extends string ? keyof T : `${keyof T & (string | number)}`,
              index: number,
            ][];
  type $DirectiveHook<
    D,
    H = Extract<
      D[keyof D &
        (
          | "created"
          | "beforeMount"
          | "mounted"
          | "beforeUpdate"
          | "updated"
          | "beforeUnmount"
          | "unmounted"
        )],
      (...args: any[]) => any
    >,
  > = D extends (...args: any[]) => any
    ? D
    : [H] extends [never]
      ? (
          el: unknown,
          binding: { value?: unknown; arg?: unknown; modifiers?: unknown },
          ...args: any[]
        ) => void
      : H;
  type $DirectiveCall<H> = H extends (...args: any[]) => any
    ? Parameters<H>["length"] extends 0 | 1
      ? (el: unknown, binding: { value?: unknown; arg?: unknown; modifiers?: unknown }) => void
      : H
    : never;
  function __vizeDirective<D>(directive: D): $DirectiveCall<$DirectiveHook<D>>;
  // @ts-ignore TS2694/TS2307: a `vue` without `GlobalDirectives` must degrade registered directives to unchecked, never error.
  type $GlobalDirectives = import("vue").GlobalDirectives;
  // @ts-ignore TS2694/TS2307: a `vue` without `Directive` must degrade registered directives to unchecked, never error.
  type $OwnDirectives<D> = D extends (infer L) & Record<string, import("vue").Directive> ? L : D;
  type $LocalDirectives<C> = C extends { directives?: infer D }
    ? {
        [
          K in keyof $OwnDirectives<NonNullable<D>> & string as string extends K
            ? never
            : `v${Capitalize<K>}`
        ]: $OwnDirectives<NonNullable<D>>[K];
      }
    : {};
  function __vizeRegisteredDirective<C, K extends string>(): K extends keyof $LocalDirectives<C>
    ? $LocalDirectives<C>[K]
    : K extends keyof $GlobalDirectives
      ? $GlobalDirectives[K]
      : unknown;
  function __vizeVaporDirective<D>(
    directive: D,
  ): D extends (...args: any[]) => any
    ? D
    : (node: unknown, value?: () => unknown, argument?: unknown, modifiers?: unknown) => void;
  const __vizeDirectiveBindingRest: { instance: null; oldValue: null; modifiers: any; dir: any };
  function __vizeDirectiveTail<F extends (...args: any[]) => any>(
    hook: F,
  ): 4 extends Parameters<F>["length"]
    ? [never, never]
    : 3 extends Parameters<F>["length"]
      ? [never]
      : [];

  // Compiler-macro signatures (aliased inside each module's __setup() scope)
  function __vize_defineProps<_T = unknown>(): __DefineProps<
    __LooseRequired<_T>,
    Extract<$BooleanKey<_T>, keyof __LooseRequired<_T>>
  >;
  function __vize_defineProps<const _T extends readonly string[]>(
    _props: _T,
  ): { [K in _T[number]]?: any };
  function __vize_defineProps<const _T extends Record<string, any>>(
    _props: _T,
  ): __RuntimePropShape<_T>;
  function __vize_defineEmits<_T = unknown>(): __EmitFn<_T>;
  function __vize_defineEmits<const _T extends readonly string[]>(
    _events: _T,
  ): (event: _T[number], ...args: any[]) => void;
  function __vize_defineEmits<const _T extends Record<string, any>>(_events: _T): __EmitFn<_T>;
  function __vize_defineExpose<_T = unknown>(_exposed?: _T): void;
  const __vize_defineModel: typeof import("vue") extends { defineModel: infer __Macro }
    ? __Macro
    : never;
  function __vize_defineSlots<_T = unknown>(): _T;
  function __vize_withDefaults<_T, _BKeys extends keyof _T, _D extends __WithDefaultsArgs<_T>>(
    _props: __DefineProps<_T, _BKeys>,
    _defaults: _D,
  ): __WithDefaultsResult<_T, _D, _BKeys>;
  function __vize_useTemplateRef<_T = any>(_key: string): __ShallowRef<_T | null>;
}

export {};
