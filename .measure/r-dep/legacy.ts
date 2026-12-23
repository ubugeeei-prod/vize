/** @deprecated use next */
export const oldValue = 1;
/** @deprecated */
export function oldCall(): number { return 1; }
export interface Api {
  /** @deprecated use fresh */
  old: number;
  fresh: number;
  /** @deprecated */
  run(): void;
}
export declare const api: Api;
export declare function overloaded(value: string): string;
/** @deprecated number form */
export declare function overloaded(value: number): number;
export declare class Base {
  /** @deprecated */
  inherited: number;
}
