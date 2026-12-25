/** Shared type helpers imported by Vize Content Mapper virtual modules. */
type VizeIsAny<T> = 0 extends 1 & T ? true : false;

export type VizeComponentAttrCamel<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}${Capitalize<VizeComponentAttrCamel<Tail>>}`
  : S;

// @ts-ignore TS2694/TS2307: older or temporarily unavailable Vue types degrade to unchecked attrs.
type VizeNativeElements = import("vue").NativeElements;

type VizeNativeElementNames = Extract<keyof VizeNativeElements, string>;

type VizeComponentNativeAttrNames = {
  [K in VizeNativeElementNames]: keyof VizeNativeElements[K] & string;
}[VizeNativeElementNames];

export type VizeComponentGlobalHtmlAttrs =
  VizeIsAny<VizeNativeElements> extends true
    ? {}
    : {
        [
          K in VizeComponentNativeAttrNames as K | VizeComponentAttrCamel<K & `${string}-${string}`>
        ]?: unknown;
      } & {
        [K in `data-${string}` | `data${Capitalize<string>}`]?: unknown;
      };

// The key witness of a generic export's fallthrough surface, computed once per
// surface; the tuple element carries no alias name for diagnostics.
export type VizeFallthroughKeyWitness<F> = [
  { [K in keyof F as string extends K ? never : K]?: unknown },
];

// Share canonical helper identities across virtual modules.
export type * from "./generated/content-mapper-types.js" with { "resolution-mode": "import" };
