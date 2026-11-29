# Strict component attrs through `mergeProps`

Jimmy Chen ([Q16solver](https://github.com/Q16solver)) supplied the reproduction
for a [`strictComponentAttrs` component that forwards `$attrs` through `mergeProps`](https://github.com/ubugeeei-prod/vize/issues/14056).

`Foo` disables `inheritAttrs` and binds `mergeProps($attrs)` on `Bar`. Vue's
`mergeProps` copies every key of every argument, so the runtime forwards every
attribute: `Bar`'s `disabled` is a known attribute of `Foo`, directly or through
an aliased import, while a name `Bar` does not declare stays unknown. A
`mergeProps` from another module may drop keys, so it forwards nothing.

vue-tsc 3.3.14 reports TS2353 at `App.vue:6:8` in all four cases: its
`hasVBindAttrs` counts only `v-bind="$attrs"`. The two unknown cases match it in
code and position; the two forwarded cases are deliberately clean.
