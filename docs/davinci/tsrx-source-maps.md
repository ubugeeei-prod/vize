# Authored TSRX source maps

The DOM compiler accepts `sourceMap: true` with `eraseTypes: false`. Rspack's
TSRX loader requests this map from its `sourceMap` option or devtool context,
then passes it through the loader chain so SWC and Rspack can compose it.
An explicit `sourceMap: false` keeps the existing plain emission path.

This is a partial source map. It records copied host TypeScript, component
declaration names, setup prop reads (including aliases and shorthand), rest
bindings, runtime prop keys and defaults, and DOM tokens whose typed emitter
writes their authored spans. Generated imports, wrappers and punctuation have
explicit unmapped boundaries. Markup expression rewrites and reconstructed
loop aliases remain unmapped until their native rewrite owners can record
proven edits. Cached static trees whose links require searching generated text
also remain unmapped. The compiler does not infer those origins from generated text.

Requesting a map does not change emitted code or the set of admitted DOM
modules. Whole-module type erasure with maps, SSR maps and Vapor maps still
produce typed capability refusals. Vite and unplugin retain their existing
mapless type-erasure paths. These limits remain open work; this slice does not
complete the source-map coverage gate.

The plain entry keeps the original `String` writer, assembly functions and
`NoLinks` DOM emitter. Requested map assembly has a separate cold entry;
origin closures and provenance are constructed there. Only map requests record
spans and serialize finite intervals. The ordinary Vue DOM map encoder keeps
its existing behavior.

Independent TraceMap tests check authored coordinates and unmapped gaps, all
JavaScript line endings and UTF-16 columns, function/type-parameter name
collisions, duplicate prop keys, setup scopes and literal lookalikes. The 30
admitted TSRX fixture names are pinned and their map-on/off code must match.
A dist-loader test checks the final Rspack `devtool: "source-map"` bundle after
SWC, alongside the existing mounted-output and erasure oracles.

The owning Rspack workflow also compares the unchanged NoMap public compile
entry against the exact PR base. Both sides build the same observer and the
same 30 inputs in independent targets, covering both raw TypeScript and the
whole-module type erasure used by Vite's default TSRX route. The same four
observer binaries qualify both option variants. Ordinary-allocation binaries measure
first-pass and warmed corpus latency in ABBA order; separate System-allocation
binaries record native compile allocation calls, requested heap bytes and
incremental peak heap. Input loading and result serialization stay outside
those windows. Output bytes must match and allocation growth fails the job.
Raw measurements, actual optimized compiler commands and all four observer
binaries are retained. Their ELF sizes describe the observer artifacts and
do not qualify shipping binaries. Existing shipping size and performance
budgets remain separate and unchanged.
