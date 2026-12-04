# Public markup API observer

This temporary measurement driver binds base `70d043ca33307ce285157ed39a3f9ddc9bd62e4f`
to head `b2adf78c1dadc9a60266df37f8c798b28b8f420c`. It adds no production source,
profile override, benchmark budget or replacement diagnostic oracle.

The manual `markup_reuse_profile` lane in PR performance observation uses the
same pinned Rust 1.100.0, ci-opt thin-LTO/16-CGU recipe and Wild linker for both
independent fresh source targets. The identical four-file example overlay is
explicitly inventoried and hashed; every tracked source must remain unchanged.
Actual Cargo JSON artifacts and verbose rustc commands identify the four
retained executables. The ordinary variant uses the default System allocator;
the separate example-only cfg uses the existing counting-mimalloc allocator.

The 41 fixed cases cover ordinary JSX and TSX, public TSRX and prepared TSRX,
default and mixed native/lowered/legacy registries, 1/16/128 admitted roots or
regions, refused JSX roots, and zero/syntax/refused TSRX early returns. Three
warmups and each case's fixed call count are part of the captured catalog.

Before timing, all four executables must produce the identical full source,
complete cold/repeated Debug result packets, counts and independent actual
parser/lowerer admission witnesses for every case. The mixed native rules panic
if their legacy hooks are called and require exact authored `<img` ranges.
Default positives require the real image accessibility rule for every root.

Every case retains 31 alternating normal process pairs. A cold window is the
first API call after registry and fixture construction; a warm window excludes
three fixed warmups. Prepared TSRX excludes retained preparation. Cold results
remain alive through the allocation snapshot; warm calls each drop their result
inside the measured loop. Separate instrumented calls retain both cold and warm
allocation windows. Three independent RSS process pairs per case execute sixteen
API calls per process; RSS is the whole-process kernel high-water mark, not PSS.
No diagnostic serialization occurs inside an API timing window.

All command stdout, stderr, receipts, capture files and raw samples are retained
in the artifact. No timing observation is removed and no automatic performance
threshold is applied. A successful workflow means protocol and packet custody
passed, not that the candidate has no regression. Failed campaigns still upload
the evidence already produced and retain the explicit failure in the manifest.

Optimized ELF hashes, symbols, disassembly and unwind frames are retained for
source-reviewed attribution of actual `Linter` frames and nested calls. The
observer's own ELF size is not the shipping CLI size. Static field sizes are
insufficient to establish actual function stack usage.

Local controls: `node --test tools/benchmarks/observers/markup_reuse/contract.test.mjs`.
Only built-in Node modules are required on the measurement runner.
