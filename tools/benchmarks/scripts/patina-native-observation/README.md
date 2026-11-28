# Patina native API observations

The owned `03-patina-native.yml` workflow compares exact product revisions on one
16-vCPU Linux host. Its initial pair is `d1af7acf2062a54ab7ece3768187de79d2aa2638`
to `b9e07b64da3cdfdd14245a8f238f29ef03dd77c8`: adding the two configured native
callbacks and retaining the existing callback order. The workflow starts on this
observer PR; once available on the default branch, dispatch accepts exact source
SHAs. It does not change existing product checks or their runner selection.

Both clean checkouts build the normal locked release CLI graph independently.
The unchanged observer links to the actual Patina, L0 and serde_json rlibs emitted
by those builds. Receipts retain compiler, source, lock, manifest, Cargo config,
flags, feature sets, artifacts, binary hashes and input hashes. There are no
temporary product manifests or dependency substitutions.
Dependency lookup follows the actual Cargo JSON library/proc-macro directories,
including isolated per-package outputs; it does not assume `release/deps` or scan
unreported target files. Real paths must stay under that side's fresh target.
One external resource observer links the baseline's already-produced libc and
serde_json artifacts and is reused unchanged for both arms. No production crate,
Cargo feature or dependency is added for measurement.

Before any timing, every complete `LintResult` Debug packet must match across
revisions and across normal and heap binaries. These packets include the authored
filename, every diagnostic and its order, severity, message, byte range, help,
labels, fixes and counts. Existing native callbacks also compare against the
compatibility entry. The baseline's missing configured-native capability must
refuse explicitly; the baseline comparison for the new route performs the real
configured compatibility work. Actual enabled instances exposed by the public
rule registry and their capability profiles are audited and bound to each sample.
Default and existing-rule registry packets must also match across revisions.
Private script/CSS callbacks are outside that introspection API; their unchanged
preset, constructor and catalog source bytes are bound in both build receipts.

There are 75 fixed coordinates: 15 lanes, each with a cold single-file run and
warmed batches of 1, 1,000, 5,000 and 20,000 files. Lanes retain default template,
SFC, JSX and TSRX entries; the old 15 native callbacks with fresh and reused arenas;
the style/deprecated-attribute pair; configured compatibility entries; and the new
configured-native entries. Every coordinate runs five rotating baseline/head/
baseline triplets. A separate instrumented binary records raw allocation counters
and must repeat the baseline counters exactly. Heap durations never enter timing
comparisons.

The API wall window excludes input loading and result formatting. Cold includes
linter construction and the first lint; warm excludes construction and one
first-file warmup. Reused-arena rows drop owned results before resetting the arena.
A fresh external Rust process observer binds the actual `Child::id()` before
waiting for that one owned child. It reads all 16 raw `getrusage(RUSAGE_CHILDREN)`
fields before and after waiting; every initial field must be zero. User/system CPU
use integer microseconds without rounding. The child identity in the native
packet must match this independently owned PID. CPU includes the child and its
waited descendants; peak RSS follows Linux's largest-child high-water rule, not
aggregate tree memory or the external observer's own RSS. Each sample starts a new observer,
so prior samples and the caller's other children cannot enter these counters.
Field and error semantics follow [Linux getrusage(2)](https://man7.org/linux/man-pages/man2/getrusage.2.html).

The external FFI boundary uses the actual platform libc::rusage type, zeroed
owned aligned storage, a checked return/errno and no retained output pointer.
Hosted controls execute actual fresh/repeated, missing-executable, nonzero,
signalled and stale-receipt paths after the source-owned observer build and before
any packets or timing. Failed/timed-out measured process groups are terminated;
their missing/failed resource packet cannot rank. Whole-process observations
include input loading, the requested warmup and the small result summary. Both
measurement binaries use `System`; these results do not characterize the CLI
allocator. Heap tracking remains separate from the external OS observer.

Controls reject incomplete packets, missing file work, changed counts, parser
refusals, unavailable measurements, wrong source identities and missing native
capabilities. The workflow retains raw commands, stdout, stderr, JSON packets,
inputs, full results and the summary for 90 days, including failed runs.

The report exposes A/A spread and raw observations without changing an acceptance
threshold. Interpretation remains a separate review. These synthetic public-API
results do not qualify CLI discovery, real-project parity, default-native routing,
zero fallback, all-rule migration or the 30-day stability requirement. They do not
qualify earlier changes merely because those changes are ancestors of the pair.
