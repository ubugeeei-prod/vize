# Literal source correctness attribution

This private CI-only driver compares exactly
`9be6799ade47abf2a2e43de2dd540c8b44f8f92d` and
`2ff622f13cb3d10624aee6c3e0556cc20834db8c`. Neither old public main nor skipped
checks can substitute for the baseline. Both source jobs retain their actual
failing status; matching failures do not turn either source green.

Four independent Actions16 jobs cover source × Vue/coverage, with fail-fast off.
Each checks out the literal product source and stages the immutable CI producer
outside it. Rust 1.100.1 and Node 24.14.0 match the observed failing source CI.
This is a correctness lane; its observer grants no timing/performance credit.

The Vue lane preserves the owning budget setup, hydration, legacy CLI/oracle
build recipes and complete 40-file no-cache supervisor. VIZE_BIN, VIZE_TEST_BIN
and VIZE_LSP_BIN bind the same actual source-built target/ci ELF and receipt.
The native TypeScript provider remains exactly 7.0.2. All frozen corpus,
snapshots, manifests, locks, gitlinks, provider identities and source hashes are
retained. UPDATE_SNAPSHOTS and test-name/phase filters are absent.

The original head has eleven reported TAP failures across nine phases; checkJs
contributes two failed children plus their failed parent. The full 40-file lane
runs even after phase failures. Original coverage is independently SFC166/167,
total744/745, with unexpected `array with as const`. The new run must establish
what literal baseline actually does rather than assuming those failures match.

Coverage runs in a fresh job with global Pkl0.27.2 and no JS install. Installing
Vue dependencies first would introduce local Pkl0.30.2, which the coverage
runner prefers over PATH. Retain the original summary command, full -vv diff
run, original writer custody controls, stdout, stderr and coverage-report.txt.
Custody-control fake Cargo is test-only and never product evidence.

The npm command is a JavaScript launcher. Bind its published 0.27.2 launcher
and loader bytes, wrapper/native package manifests, actual resolved x86_64
ELF bytes and native version independently. Retain the actual Pkl ELF and
repeat complete identity checks after all coverage commands. The launcher SHA
alone grants no native-provider identity credit.
Partial provider observations remain in `pkl-candidates.jsonl`; a recheck
failure is recorded while the remaining source/corpus/result receipts finish.
The native ELF hash binds observed bytes; it does not claim an independent
verification of the native package tarball's SRI.

The observer preserves returned synchronous child stdout/stderr, arguments,
input, status, signal and thrown errors without changing the invocation or
result. It addresses first assertions that fail before .snap.actual exists.
Original LSP wire capture remains the authority for asynchronous sessions.
Retain all actual snapshots, topology, build receipts and differential wires.
Temporary fixture workspaces can still be removed by their original finally
blocks; this lane does not disable cleanup or mutate the oracles.

Compare exact assertion names/payloads and complete retained packets, rather
than only an exit code or failure count. A shared observed failure does not
exercise assertions hidden after that first failure. No baseline failure,
source check, correctness gate or performance gate is waived.

The first producer run 46158042898 failed before product commands: its full
tracked source manifest exceeds Node's default 1 MiB synchronous capture limit.
The corrected custody reader has an explicit 64 MiB bound and rejects spawn
errors. All four cells run controls for complete 2 MiB output, real command
failure, passive capture, spawn errors and signal termination before product
commands. The failed producer log remains retained; it grants no baseline or
correctness attribution.
