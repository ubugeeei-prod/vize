export declare enum Fruit { Apple = 0, Banana = 1 }
export declare const enum Size { Small = 'small', Large = 'large' }
export interface Basket { label: string; content: { fruit: Fruit } }
export interface Box<T> { value: T }
export type Choice = Fruit | string | undefined;
export declare function pick(done: () => void, ready: boolean, fruit: Fruit): void;
export declare function fill(basket: Basket): void;
export declare function wrap<T extends Fruit | boolean>(value: T): T;
export declare function put<T>(box: Box<T>, value: T): void;
export declare const fruits: Box<Fruit>;
export declare const count: number;
export declare const loose: { label: string; content: { fruit: number } };
