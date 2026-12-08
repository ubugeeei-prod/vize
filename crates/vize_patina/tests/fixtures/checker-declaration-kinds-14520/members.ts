export class Counter { value = 0; increment(): void { this.value += 1 } }
export interface Methods { call(): void; value: number }
export const record = { fn: function () {}, arrow: () => {}, method() {} };
