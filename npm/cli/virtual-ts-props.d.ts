// Internal callable-props declarations shared by the public SDK entries.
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
export type $UsesCallableProps<C> =
  $IsLibraryGenericExport<C> extends true
    ? true
    : C extends
          | { __vizeCheck: any }
          | { readonly __vizeComponentMarker: true }
          | { __vizeResolveProps?: unknown }
      ? false
      : C extends abstract new (...args: any[]) => any
        ? false
        : C extends (...args: infer __A) => infer __R
          ? "0" extends keyof __A
            ? __A extends [any, any, ...any[]]
              ? false
              : 0 extends 1 & __R
                ? false
                : __R extends {
                      type: unknown;
                      props: unknown;
                      key: unknown;
                      children: unknown;
                      component: unknown;
                      el: unknown;
                      shapeFlag: number;
                      patchFlag: number;
                    }
                  ? true
                  : false
            : false
          : false;
export type $PropsResolver<C> = C extends { __vizeResolveProps?: infer __F }
  ? __F extends (...args: any[]) => any
    ? __F
    : (props: any) => {}
  : $IsLibraryGenericExport<C> extends true
    ? C
    : (props: any) => {};
export type $CallablePropsResolver = {
  <P>(component: (props: P, ...args: any[]) => any): (props: P) => { __ctx: { props: P } };
  (component: unknown): (props: any) => {};
};
export type $PropsResolverFor<C, F> =
  $IsLibraryGenericExport<C> extends true
    ? $PropsResolver<C>
    : C extends { __vizeResolveProps?: unknown }
      ? $PropsResolver<C>
      : $UsesCallableProps<C> extends true
        ? F
        : $PropsResolver<C>;
export type $ResolvedContextProps = <R>(
  resolved: R,
) => R extends { __ctx?: infer __X }
  ? NonNullable<__X> extends { props: infer __P }
    ? __P
    : R
  : R;
