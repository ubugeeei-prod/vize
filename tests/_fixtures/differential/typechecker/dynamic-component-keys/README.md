# Dynamic component keys

Vue's reserved `key` on a `<component>` is typed through whatever its `:is`
evaluates to. A component constructor declares the `key` of `VNodeProps`, so a
`string | number | bigint` key is reported. A tag name, a `VNode`, a union of a
component with a tag name, a static `is="div"` or a missing `is` accept any key.
Vize checked every `<component>` key against `PropertyKey | undefined`, which
reported Reka UI's `TreeVirtualizer.vue` (`:is` is a `VNode`) where vue-tsc is
silent, and anchored every component key report at the end of `key` instead of
its start.

`List.vue` covers each target. Lines 19 to 25 stay silent; the dynamic
constructor targets on lines 26 to 28, the static `Child` on line 29 and the
native `div` on line 30 are reported at the authored `key`. Against vue-tsc
3.3.14 (TypeScript 6.0.3, Vue 3.5.17) every report has the same code and
position.
