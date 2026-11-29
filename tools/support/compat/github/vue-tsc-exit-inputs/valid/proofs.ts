export type Assert<T extends true> = T;
declare global { function useTemplateRef<T = string, K extends string = string>(key: K): import('vue').ShallowRef<T | null>; }
export type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2)
    ? (<T>() => T extends B ? 1 : 2) extends (<T>() => T extends A ? 1 : 2) ? true : false
    : false;
export type IsAny<T> = 0 extends 1 & T ? true : false;
export type IsNever<T> = [T] extends [never] ? true : false;
export type IsUnknown<T> = IsAny<T> extends true ? false
  : unknown extends T ? [keyof T] extends [never] ? true : false : false;
export type IsReadonly<T, K extends keyof T> =
  Exact<Pick<T, K>, { -readonly [P in K]: T[P] }> extends true ? false : true;
