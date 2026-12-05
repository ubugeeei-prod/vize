# Allocation contract diagnostic protocol

This diagnostic ref is never merged. One dispatch, one Ubuntu job, read-only
repository credentials. No release, production workflow, policy, budget, or
baseline changes. Do not dispatch until the parent reviews this exact driver.

The sources are immutable: historical qualified 5b9e2ecf17fcc6697e99ee75897e2404a9870fbd,
current 463bb1ce6fa9ba3354a14314bfbb88d2404db05c, capacity-only candidate
d5c51538eac2541435e97ad87f195560233708fd. The workflow driver has its own ref.

The preparation gate checks each exact source and initially clean checkout,
then checks all tracked tree entries of current versus candidate. The only
permitted change is the exact directives SmallVec capacity 8 to 16 in batch.rs.
It extracts all seven original benchmark raw inputs and checks their byte
counts and SHA256s against pinned-inputs.json, for all three sources.
All twelve historical required paths were checked through GitHub file metadata
at the exact historical ref before review; qualified-path-metadata.json records
their complete blob OIDs. The hosted checkout must match those OIDs too.

Historical/current manifests, locks, profiles, features and source config may
differ. Each is recorded independently and preserved. Storage bench source is
asserted byte-identical across the historical/current boundary, while Patina
bench source may differ. All seven raw input payloads must match the fixed pins.
The observer bytes are identical to the parent-proposed observer. It is injected
as an untracked example beside vize_l1_to_l2; tracked sources must stay unchanged.

Each source has a unique run-and-attempt-scoped target directory, initially
absent. No Cargo target graph is restored, cloned, copied or shared. Compiler
wrappers and target overrides are refused. Historical/current targets are
removed only after complete output and binary/feature custody is preserved;
the candidate target remains independently fresh when the canonical gate starts.
No local compilation or dependency installation is part of driver preparation.

Rust 1.100.0, x86_64-unknown-linux-gnu and Wild 0.9.0 are checked and recorded.
The candidate's canonical setup-rust-script action installs the original pin.
The observer requests the original bench profile with `cargo build --profile bench`;
source manifests and profile overrides are used as-is. Cargo documents that
the selected profile also applies to examples, and bench inherits release:
https://doc.rust-lang.org/cargo/reference/profiles.html#profile-selection
Build parallelism is
two on ordinary Ubuntu; no timing conclusion depends on it. Compiler/linker
configuration, versions, hardware, source/observer hashes, root and observer
manifests, lockfiles, feature declarations and Cargo artifact feature lists are
retained. Executable bytes are hashed; executables are not uploaded.

Before any canonical gate execution, the same bench-profile observer runs the
three failed emitter inputs on historical/current sources. It records complete
preamble and code strings, parse/lowering diagnostic counts, op and scope counts.
Raw JSONL plus separate UTF-8 preamble.js/code.js files and hashes are retained.
full_output.js is their exact byte concatenation, with no inserted separator;
its complete hash and both original field boundaries are recorded.
Comparison uses exact bytes; differing outputs and counts are explicitly recorded
with direct files and optional textual diffs. No output is normalized or blessed.
This stage collects behavior only: no performance measurement or speed claim.
The observer executable comes from the unique Cargo compiler-artifact with the
matching target name and exact injected source path. Its resolved executable
must be inside that role's owned target, and be ELF64 x86_64. The exact returned
path is executed and hashed before/after execution; no Cargo layout is assumed.
Historical/current executed binary hashes must differ, or custody fails.

The candidate then runs its exact original
.github/scripts/workflows/full-qualification/davinci-allocation-gate.sh.
The canonical shell command, inputs, measured windows, budgets and bench flags
are unchanged. Lock mutation causes a failure. Its actual exit status is retained
and propagated, including an expected nonzero status. Reports and executable
hashes are preserved before leaving this step; upload/final custody run always.
Canonical binary custody parses the actual Cargo `Running benches/... (path)`
lines, resolves each path strictly inside the candidate's owned target, and
hashes those executed files. Both storage and markup receipts are mandatory
when all seven reports exist. No release/deps layout assumption is made.

Expected qualification boundary: candidate restores Patina JSX allocations 0
and S2 allocations 7. Three emitter exact-count decreases and the v-on exact
peak-byte mismatch may remain four failures. They are not accepted as speedups.
The canonical && chain skips the Musea producer/comparator tail after such
failures; this remains explicit. No separate optional Musea rerun is included.
An expected red campaign is still qualification-blocked, not a green Full check.

Any checkout, input pin, lock preservation, observer build, or custody failure
invalidates downstream conclusions. No early failure is counted as a win.
