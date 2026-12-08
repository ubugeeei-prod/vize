# Inline Art allocation fixture

`inline-badge.vue.txt` is the exact 1943-byte `examples/vite-musea/src/components/MuseaBadge.vue` from allocation-qualified commit `5b9e2ecf17fcc6697e99ee75897e2404a9870fbd` (Git blob `cc537642b6940e6fd91d32dc4453ee3f2b4b6789`, SHA-256 `c9644c01be5e2425d2d1cef53caaa5531f303ff00451c6539676f6b3cf82af1d`). Run 43736958349 / job 132881575435 measured the original inline `defineArt()` case at 10 allocations.

The live gallery later removed `defineArt()` and changed the variant component tags. This fixture keeps the original measured workload independent of gallery edits. Its bytes must not be reformatted. The allocation window, benchmark ID, and existing 10-allocation budget stay unchanged.

`inline-badge.expected.json.txt` describes every owned parser-result field under default options and an empty filename, including the full source, metadata, variant bodies, scripts, styles and byte locations. This candidate reference is derived independently from the frozen source. Hosted qualification must compare the actual whole JSON bytes from the qualified parser and current parser against it before acceptance. The benchmark checks it outside every measured allocation window.
