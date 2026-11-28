# Actual editor authored-span projection probe

This diagnostic calls the shipped public `TemplateDocument::read` and
`TemplateRead::authored_span` APIs. Descriptor selection and document analysis
finish before the four measured empty, ASCII, Unicode and refused-boundary
requests. It compiles each immutable source's actual crate with its existing
resident-template-passes feature; no copied kernel or visibility override is used.

The independent native oracle checks every endpoint pair through one byte past four
ASCII/Unicode/empty template bodies, plus u32::MAX, against standard str::get and
the original file base. All outputs and original-source coordinates must match.

The authored client, fixtures, marker bytes, release profile, allocator, guest
protocol, compiler and Callgrind identity are fixed before measurements. The
driver uses the same fresh fixed-path A/B/A/B protocol as the retained text
probe, keeping all four actual ELFs, 48 raw dumps, source/lock/environment receipts and
three identical Callgrind executions per build, plus an independent uninstrumented native preflight whose output/exit/binary/source hashes are retained. Any positive instruction row fails.
Shipped-corpus, wall-time and memory qualification remain separate obligations.

Only this temporary branch's shipped-profile-measure dispatch runs the probe.
No production default or performance acceptance rule changes.

The file base in the native oracle is 23. u32::MAX is tested as a relative
endpoint; near-limit file bases are covered by the actual kernel proof, not
claimed as native coverage here.
