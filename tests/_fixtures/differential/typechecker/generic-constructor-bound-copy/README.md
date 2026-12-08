# The bound-instance copy of a constructor usage's props

The whole-props check of a constructor usage reads the `$props` of the
instance that a copy of its props literal constructs. That copy is
inference-only, but a `$global` read inside one of its values still published
its receiver anchor, so an error in the value was reported twice: once where
vue-tsc reports it and once seven columns to the right. Vuetify's docs
reported `$vuetify` this way on `<v-img :width="$vuetify...">`. The copy is
now inert, and an inert copy publishes no anchor.

The bound instance also made a generic constructor check the narrowed value
of a ref that a generic SFC destructured. Vize unwrapped it through
`Ref<infer __V>`, which also infers from the setter's type argument, so
`ref<U[]>([])` read as `U[] | UnwrapRefSimple<U>[]` and `<List :data="more">`
was rejected against `U[]`. Elk's `<WindowVirtualizer :data="items">` hit
this. Vue's `DistributeRef` reads the getter only, and so does Vize now.

Against vue-tsc 3.3.14 (TypeScript 6.0.3, Vue 3.6.0-beta.10) on the same
files both report exactly the two `$missing` rows, with the same code,
position and message.
