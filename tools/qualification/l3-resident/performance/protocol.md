Test-only constructor successor pins candidate
`c5ff66db98c67efd78e5c6d1dd173a3ae3ce55bb`. The first7cd correctness run47247266471
failed E0061 before product execution: its new empty-source test used
`String::new()` instead of `String::from("")`. This child changes only that
constructor; every production byte and all protocol conditions are unchanged.
That first failure and the complete history below remain retained verbatim.
Fresh functional PASS and independent source review precede any future use;
this source preparation performs no build, dispatch or measurement.

Prospective single-slice product successor: this source pins candidate
`7cd651198ea073cfa63c8c0c236099d02f00f12f` against the same merged B9b4 baseline.
The candidate adds only a safe checked root-span frame API and its resident
reader call, preserving the earlier get-before-size error order and actual root
borrow. Its correctness and performance require fresh owning hosted evidence;
this source preparation authorizes no execution and claims no improvement.

All earlier raw failures and HOLDs remain: C38a run47231412206 was a HOLD;
F43 run47237099193 failed setup before data; the later actual F43 full run
47242532245 was a HOLD (all14 allocations equal,12 lower Ir/two equal same-Arc
Ir, seven wall upper bounds above1). No old samples are pooled, retried or
credited to this changed candidate. The complete historical protocol below is
retained verbatim; its earlier setup-time statements describe that prior stage.
The v2/4096 fixed wall batches,14cells/136processes/31BC+31AA,3alloc+3Ir per side,
System/features, windows, AA holds, acceptance criteria, deadlines and pinned
APT transport are unchanged.

This setup-only successor preserves failed run47237099193 at exact49de. Both
builds succeeded, but the measurement host's apt installation hit its unchanged
5-minute limit while retrieving22.4MB from Azure. No measurement controller or
guest ran and no comparison artifact existed: f43 has zero samples, not a HOLD.

Before apt on BOTH build hosts and the measurement host, the SHA-pinned setup
helper requires the existing canonical regular /etc/apt/apt-mirrors.txt, captures
all original bytes as base64 plus size/SHA256, requires the exact already-owned
HTTPS archive priority2 line once and selects ONLY that constant line. Original
cloud-preferred rows remain audit bytes only; no cloud/URL fallback is evaluated.
Actual prior B used AWS152B while C/measurement used Azure144B, so no guessed
whole-file144B reconstruction is required. Missing/duplicate/lookalike archive
rows, symlinks, aliases and unexpected file kinds refuse before modification.
The selected file bytes/SHA/URL are logged after durable write.

Both prior build logs and the failed measurement selected EXACT valgrind
1:3.22.0-0ubuntu3 and libc6-dbg2.39-0ubuntu8.12 (0upgrades,2new packages). This
successor pins that exact pair in install argv. A complete dpkg query must show
any pre-existing target package already has those versions/amd64/installed status;
after installation both exact identities are mandatory and logged. Unavailable,
different or downgraded packages fail; there is no alternate version or mirror.
Existing header/package/binary/version equality across both builds/measurement
remains unchanged. No local packages were downloaded during source preparation.

Apt command options use Acquire::Retries=0, Acquire::http::Timeout=30 and
Acquire::https::Timeout=30; no retry, caught install failure or deadline increase.
The build setup stays8minutes, measurement setup5minutes; all existing controller
900s/child120s and source/feature/System/window/threshold conditions are unchanged.
The setup helper changes ONLY the mirrorlist. Repository suites/components,
Signed-By/keyrings and apt authentication options are not rewritten. Apt still
verifies signed release metadata and the package checksum chain; exact package
versions plus the existing header/tool identity gate constrain payload identity.
This is a static official transport selection, not an unsigned package source.

Owning source links (read-only source research, not copied package payloads):
- Exact failed image ubuntu24/20261129.29 resolves to runner-images commit
  869a8c5bac4db14fb1aa56a3a3aa28db5b23e253. Its source script unconditionally
  appends the official HTTPS archive row and uses mirror+file routing:
  https://github.com/actions/runner-images/blob/869a8c5bac4db14fb1aa56a3a3aa28db5b23e253/images/ubuntu/scripts/build/configure-apt-sources.sh
- The SAME image uses the actual Acquire retry/http/https timeout settings:
  https://github.com/actions/runner-images/blob/869a8c5bac4db14fb1aa56a3a3aa28db5b23e253/images/ubuntu/scripts/build/configure-apt.sh
- APT upstream documents mirror rows/priorities, CLI configuration overrides,
  exact package versions and signed Release→Packages→payload checksum identity:
  https://manpages.debian.org/bookworm/apt/apt-transport-mirror.1.en.html
  https://manpages.debian.org/bookworm/apt/apt.conf.5.en.html
  https://manpages.debian.org/bookworm/apt/apt-get.8.en.html
  https://manpages.debian.org/bookworm/apt/apt-secure.8.en.html

This source fixes one future comparison of NEW cache-inline product
`f43c571045e49c4bf96964a9eaaa60a5f77339b0` against merged baseline
`9b4af6523004ea4a5389fd1c1d91ee7dcd4005cb`. Relative to held C38a, the library
change is only #[inline] on TemplateRead::report. The actual f43 benchmark adapter
changes only REPETITIONS 256→4096 and response schema v1→v2; both sides compile
those identical adapter bytes. Fresh f43 correctness and exact peer review must
pass before the single future comparison. Source preparation grants no acceptance.

The estimand is explicitly fixed4096 batch throughput of whole requests INCLUDING
all returned-report consumption/destruction, not an inferred single-request latency.
Validate/observe/instruction still request exactly one scenario per cell; their
windows, counters and dump requests are unchanged. The returned full wire and
one separate untimed PassObserver replay remain as before. No ordinary product
fields or internal measured pass counters were introduced.

Historical C199 run47222501072 failed in Ir-1-B due to unavailable build headers.
Header-fixed diagnostic47226186351 completed only six Ir processes, acceptance:false,
and four C199 cells increased. C38a full run47231412206 completed136 but was HOLD:
ten wall bounds failed and two same-Arc Ir counters increased by1. All raw failures,
HOLDs and partial work remain separate; no old samples are pooled, redrawn for an
unchanged product, offset, excluded or used to excuse this new comparison.

The workflow retains pre-build Valgrind provisioning on BOTH sides; headers,
package/version, executable and actual --version are retained and compared with
the measurement host before/after all136 processes. It invokes the original full
31BC+31AA+3alloc+3Ir-per-side schedule, same14cases/thresholds/flags/System/release
profile, with unchanged15-minute driver and120-second child caps.

Declared WALL batch totals are source-derived fixed-loop totals, NOT measured
internal pass counters. Each request calls the same public read/report route for
every scene frame. Earlier reports drop inside sequence(); the final returned
report is black_box-consumed and dropped by the timed loop. Every listed total
is exactly16× its previous256 total. Preflight, the post-batch return, source/wire
formatting and the one observer replay are outside these loop totals.

| Cell | Requests | Public reads = all report drops | Final reply drops | Intermediate drops | Previous256 public reads |
| --- | ---: | ---: | ---: | ---: | ---: |
| small/fresh-document | 4096 | 4096 | 4096 | 0 | 256 |
| small/same-arc | 4096 | 4096 | 4096 | 0 | 256 |
| small/equal-arc-roundtrip | 4096 | 8192 | 4096 | 4096 | 512 |
| small/prefix-roundtrip | 4096 | 8192 | 4096 | 4096 | 512 |
| small/body-roundtrip | 4096 | 8192 | 4096 | 4096 | 512 |
| small/damaged-roundtrip | 4096 | 8192 | 4096 | 4096 | 512 |
| small/lifecycle | 4096 | 20480 | 4096 | 16384 | 1280 |
| width64/fresh-document | 4096 | 4096 | 4096 | 0 | 256 |
| width64/same-arc | 4096 | 4096 | 4096 | 0 | 256 |
| width64/equal-arc-roundtrip | 4096 | 8192 | 4096 | 4096 | 512 |
| width64/prefix-roundtrip | 4096 | 8192 | 4096 | 4096 | 512 |
| width64/body-roundtrip | 4096 | 8192 | 4096 | 4096 | 512 |
| width64/damaged-roundtrip | 4096 | 8192 | 4096 | 4096 | 512 |
| width64/lifecycle | 4096 | 20480 | 4096 | 16384 | 1280 |

Budget planning uses actual c6fd run47231412206 completion JSON, artifact15787193887
(11,309,191B SHA2566bed44eb4e2abdc991a7757a58662e0a107a4d9b7a699c5cafb2f153801d0ca3).
Its124 native-time commands sum22.240949839s;26 other commands sum13.673745540s.
The driver snapshot reports39.674s elapsed, leaving3.759304621–3.760304621s
observed noncommand overhead. Scaling the ENTIRE native-time command sum16× and
retaining other commands/overhead estimates373.288247585–373.289247585s (<900s).
The scaled maximum native child is3.116439120s; unchanged other max2.146111815s
(<120s each). These are planning estimates, not measured f43 performance or a
future-host guarantee. Final receipt persistence and future overhead are not
fully bounded by that snapshot; all live monotonic caps still fail closed unchanged.
No budget, cap or acceptance threshold was increased.

Two Ubuntu 24.04 jobs each build normal and instruction-enabled examples from
fresh independent Cargo targets, with the source-pinned Rust 1.100.0 compiler,
Node 24.14.0, two build workers, --locked --release, target-cpu=x86-64 and fixed
SOURCE_DATE_EPOCH. Release remains opt3/fat LTO/one codegen unit. System is the
actual allocator below CountingAllocator. Every actual ELF, Cargo JSON, complete
metadata graph, source/lock/tool identity and command status is retained before
deleting only the completed disposable target. Same-run/current-attempt artifacts
must come from successful prerequisite jobs and pass final deadline receipts.

The final Ubuntu job installs instrumentation before starting its independent
15-minute driver. It authenticates all four ELFs and both compiler/tool owners.
Every guest uses the same absolute executable path, cwd, argv0 and closed
environment; its CPU is the first actual allowed CPU. Every existing controller
thread is pinned to the second CPU and verified. This does not prove host isolation.

Fourteen fixed cells cover two input widths and seven actual public request
sequences: new document, same Arc, equal-text Arc roundtrip, shifted prefix,
changed body, recovered body and lifecycle. There is exactly one ordinary public
request preflight, then a reset. NoObserver is used inside every measurement.
Time measures 4096 requests and returned-reply destruction. Allocation/Ir each
measure one whole request through its returned reply, before final reply drop;
intermediate roundtrip replies and a new document's teardown are inside. Fixtures,
all reply formatting, complete hex witnesses and a separately labeled actual
PassObserver replay stay outside the windows. Replies, all static rows, visits,
sources/frames and ordered work events must match across every response.

The immutable schedule is 31 adjacent B/C pairs with alternating order, then 31
same-B A1/A2 pairs with alternating order, then three allocation and three real
Callgrind processes per side: 136 processes, each containing all fourteen cells.
Each process is fresh. No omitted pair, restart, automatic retry, favorable probe
reuse, outlier removal, cross-cell offset, AA subtraction or added tolerance is
permitted. All first failures and raw stdout/stderr/dumps remain available.

For every cell, the order25/31 C/B wall-ratio bound must be <=1. Its exact one-sided
binomial tail is 942649/2147483648. The fourteen-cell union bound gives simultaneous
median-upper coverage >=0.9938546279445291, conditional on independent per-cell
pairs with a stable median/distribution. No independence across cells is assumed.
AA order6 and order26 must bracket1; that is a diagnostic hold control, not a
stationarity proof or correction. Every allocation vector must repeat exactly
three times within each side, and C calls/peak/signed live delta must each be <=B.
Every real Ir count must repeat exactly within side and C<=B. Malformed/missing
inputs refuse; semantic mismatch, variation, uncertainty or a regressing metric
holds acceptance. A console/result status is diagnostic until the controller
passes final source identity/deadline checks and actually exits successfully.

Build driver budget is75 minutes with35-minute maximum child commands inside a
100-minute job; its workflow command step is78 minutes. Measurement driver is15
minutes with2-minute child commands inside a40-minute job and18-minute step.
Both retain raw prefixes up to64MiB/stream before fatal UTF8 decoding (16MiB cap),
kill detached groups/observed descendants and enforce authoritative monotonic
completion after final synchronous parsing/hashing/persistence. Uploads are always
attempted. No local Rust build or measurement is part of source preparation.
