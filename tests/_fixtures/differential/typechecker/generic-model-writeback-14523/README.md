# Per-usage generic v-model payload (#14523)

The original defaulted generic accepts the parent literal union. A widened `T | number` update must report TS2322 at App.vue:9:18, with or without the default. Controls also infer T from another prop (`NoInfer<T>` on modelValue) disable strictTemplates, and retain a fixed imported Emits contract when the child has only a props resolver. `canon-generic-model-writeback.test.ts` compares complete mapped diagnostic identities against vue-tsc using the built CLI. Source tests cover inline/shared helper availability and write-back ownership.

These authored inputs do not claim a native parity diagnostic pack. The published 0.850.0 reproduction fails the defaulted valid case and misses the non-default widened event.
