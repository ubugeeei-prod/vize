This experimental producer covers `compiler-vapor-vue36/sfc-js` only. The sibling
`v1-vapor-five-case-ts` covers SFC TypeScript with the same pinned runtime.
Neither fixture promotes the canonical Vue baseline or Vapor maturity.

Positive, negative, boundary, malformed-edit and repair cases run through actual
native `compileSfc` calls with `vapor: true`, in both compiler modes and Unicode,
CRLF and real symlink topologies. Repair edits the actual malformed file. All
30 ordered observations retain the exact compiler request and complete native
result, including code, CSS, maps, diagnostic details and every returned field.

The independent `@vue/compiler-sfc` and `@vue/compiler-vapor` are both pinned to
3.6.0-rc.19. Native and reference modules execute without rewriting under that
version's actual `vue.runtime-with-vapor.esm-browser.js` and `createVaporApp`.
They mount, click, and unmount without warnings. TypeScript reference modules
remain `.mts`, using Node's native type stripping. Declaration maps are checked
in both directions against authored UTF-16 positions, including astral text.

The existing native Vapor diagnostic contract aggregates template errors under
`VAPOR_TEMPLATE_ERROR` with the template content's authored range. Its complete
message and range are checked directly and retained unchanged. VDOM's distinct
per-error codes and ranges remain checked by the original VDOM fixtures.

The oracle was observed in two independent processes using public 0.887.0;
`manifest.json` records its source, immutable tag, actual native image hash and
all input/runtime-lock hashes. Independent runtime, diagnostic and map laws
passed before freezing. This is a reference oracle, not a candidate receipt;
there is no CI update mode. Existing VDOM oracles are unchanged.

Actions requires clean source, Node 24 Linux x64 GNU, the exact candidate,
run and attempt, actual generated SDK and source image/token, and two actual
processes loading that image. Original packets, exceptions, executed module
bytes, SDK and image remain artifacts. Only the two generated SDK files may
differ from tracked source after the build. No registry fallback is allowed.

Five selectors cover no other language, renderer, host row or release blocker.
The 440-selector inventory, 420 required host rows and all six release gaps
remain enforced. Protocol tests use synthetic envelopes and publish no proof.
