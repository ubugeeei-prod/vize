# Disabled reactive props destructuring

`Layout.vue.txt` captures `count` as the JavaScript local `initial`. The explicit
configuration must retain that declaration and SSR must read `$setup.initial`.
The unconfigured control uses the existing reactive mode and produces a different
complete module.

`module.expected.txt` is the exact 602-byte `code` field from the actual source
CLI JSON output. It was observed with Rust 1.100.0 on Ubuntu 24.04 using
`cargo build --locked --profile ci -p vize`, source
`30065e65f699d7d8f6b148b86bacff24c5c24f1c`, in
[Actions run 47462478918](https://github.com/ubugeeei-prod/vize/actions/runs/47462478918).
The checked-out source was clean. The same artifact retains the complete CLI
JSON, configured/default outputs, input hashes, toolchain and source identity.
The module SHA-256 is
`ad5de310964f873b8b95eb441de12fde6eec53834128e6d37841969dee4808e0`.
There were no fixture update flags or candidate output transformations.

The compiler pack invokes:

```sh
vize build Layout.vue --format json --output out --ssr --config vite.config.mjs
```

The new native regression compares the exact module bytes using `filename:
"Layout.vue"`, `propsDestructure: false`, `ssr: true`, `inlineTemplate: false`,
`isTs: false`, and `isProd: false`. These match the actual CLI's separate template
shape, filename/script ID and ordinary JavaScript output settings.

`official-vue3.5.42.json.txt` records the untouched historical
`props-default-type-diagnostic.input.txt` through pinned `@vue/compiler-sfc`
3.5.42 `parse` and `compileScript`. False accepts its ordinary JavaScript default;
True and omitted mode retain the reactive props-default type diagnostic. This
explains the explicit False historical successor for
[issue #14447](https://github.com/ubugeeei-prod/vize/issues/14447).

The complete historical successor was measured twice without update flags from
source `1f161fd0976cb6ddf286d8ec12ce90dfd51bb100` in
[Actions run 47463684477](https://github.com/ubugeeei-prod/vize/actions/runs/47463684477).
The repeated 7,661-byte packets have SHA-256
`d61994bd3ed01ccb4e4ed3cc2bb2b7636d546c6ae71c920f4715bcc4bdaa4539`.
After the already registered Vue import binding correction, only the explicit
False diagnostic case's complete `compileResult` changes from `Err` to `Ok`.
Its original options, entrypoint, located context and located diagnostic remain
identical. The archived packets and original reference hashes remain intact.

`modes.vue3.5.35.json.txt` pins 44 independent stock records through
`@vue/compiler-sfc`, Vue runtime and renderer 3.5.35, with TypeScript 6.0.3.
Every record retains its source/options, full generated script and bindings,
raw warning arguments and complete error message/code frame. Successful records
also render the same setup instance with props 1 then 2. Direct `defineProps`
reads reactively by default/true, captures under false and rejects under error.
`withDefaults` captures in every mode, including error. Callee and inner-call
parentheses remain macros; TypeScript-wrapped callees remain runtime calls, and
a TypeScript assertion on `withDefaults`' first argument is rejected. The
original L2 destructuring pattern keeps all five setup-const bindings and its
raw warnings. The tooling test compares the complete records and fixture hash;
it performs no candidate output normalization.

The `withDefaults` historical successors were observed from product source
`736030115bbb84576f9c24707c9ff1b48f57ee23` in
[Actions run 47481411427](https://github.com/ubugeeei-prod/vize/actions/runs/47481411427),
using Rust 1.100.0, the `ci` profile, and the owning SFC job's exact feature sets
for all 16 relevant packages. Both target and build directories were initially
absent. Untimed mode controls exercised the new code before observing all 1,810
historical cases twice through the original owning observer. Every complete
packet repeated exactly; 1,809 original snapshots remained byte-identical and
no error count changed. Only `c1d-type-props-with-defaults-required-flags-671`
changes: its ordinary captured locals, render references, and binding kinds.
Its complete new snapshot is selected by that exact case ID; the original
input, options, snapshot and all other selections remain intact.

The original inline helper also repeats its complete 307-byte result exactly,
restoring the captured declaration. Its successor compares all 307 raw bytes directly;
the original snapshot remains intact.
The receipt at
`crates/vize_atelier_sfc/tests/fixtures/compile-history/props-capture-14447.json`
records full original/successor/input/index hashes, feature fingerprints, the
source identity, fresh directory paths and the retained artifact. No fixture
update flags or additional output normalization were used. The diagnostic
workflow and capture observers are absent from the product branch.
