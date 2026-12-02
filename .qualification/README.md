# Component key cache qualification successor

This is preparation only: no successor native build, measurement, dispatch, merge decision, or runtime qualification has occurred. The new execution sources are safe base `609a688ae09c01a52a3c2ffa22c2acef742691d1` and isolated product head `34043e0bed37a741b54ab9c6c4935a14d013777b`. `source-composition.json` and `source-delta.patch` bind the exact 26-file product delta, whose inverse recovers the complete safe base tree and all four safe lockfiles. The reporter-document deletion in the historical performance comparison is excluded from that product delta.

The historical product head `7f5e8fd0008479c1d6f56e0b9912d866fd72df68`, frozen controlled driver `b6972c61228`, original run `46912894237`, its complete packet, and the original +31% candidate remain visible. This successor does not erase or replace them. `advisory-matching-preregistration.json` preserves the exact original preregistration bytes; separately pinned `original-advisory-invocation.json` and `original-advisory-stdout.txt` authenticate details recovered from the original run. No historical frozen ref is modified.

The three lanes use the same canonical corpus and explicit pinned runtime:

| Lane | Timed reporting | Rayon | Go | Servers | `VIZE_BENCH` |
| --- | --- | --- | --- | --- | --- |
| `check-1` | Existing JSON argv | 1 | 1 | 1 | Absent |
| `check-max` | Existing JSON argv | Default | 8 | Default | Absent |
| `check-1-advisory` | Original default reporting and exact original argv order | 1 | 8 | 1 | `1`, as in the original receipt |

The advisory command is `check . --quiet --servers 1 --tsconfig <canonical-corpus>/tsconfig.json --no-config --corsa-path <pinned-runtime>`. It contains no format flag. Its text summary must match the source-owned formatter, file/error/warning counts, status and every other character. Only the five named total/collect/imports/gen/corsa `Duration` fields may vary, using finite nonnegative values in the formatter's two-decimal `ns`, `µs`, `ms` or `s` grammar. The formatter source has identical SHA-256 bytes on both execution sources and is pinned in the plan.

Immediately after every advisory primary invocation, an untimed invocation appends only `--format json` to the same command and uses the same executable, canonical input and complete cache environment. The full JSON packet must retain every program and compiler option, every file, duplicate diagnostic and all counts against the frozen expected packet hash. Timed-after, authentication-before and authentication-after receipt keys, lengths, full-content hashes and build-info witnesses must remain identical. Any missing or changed witness aborts the campaign; the probe cannot silently prime or repair the supported persistent state. Both primary and authentication stdout/stderr, command, environment, exit, signal and witness receipts are retained individually. Authentication latency never enters primary timing or RSS summaries.

For each lane, mode and candidate/A-A/H-H case, each side receives two separate priming rows followed by 16 balanced AB/BA pairs with alternating case order. Each lane/mode also records three separate RSS observations per candidate side. Fresh invocations use the reviewed `392b2e363fc` helper to create independent empty supported roots physically outside the corpus, then remove only those owned roots after primary and authentication receipts are captured. Primed invocations retain separate owned lane/mode/case/side roots and require stable real receipt and build-info witnesses. All calls preserve `HOME`; `VIZE_CANON_CACHE_ROOT`, `XDG_CACHE_HOME`, `TMPDIR`, `TMP` and `TEMP` are isolated. A four-call same-byte relocated executable probe retains exact executable byte length and nanosecond mtime while testing receipt-key switching.

The fixed schedule yields `3 × 2 × (3 × 2 × (2 + 16) + 2 × 3) + 4 = 688` primary invocations, plus `2 × (3 × 2 × (2 + 16) + 2 × 3) = 228` advisory format authentications: **916 CLI invocations and 18 summaries**. All observations are retained, with no changed threshold, tolerance, favorable retry or automatic performance verdict.

The original 700 unresolved-module findings remain workload context. Exact packet equality does not prove type soundness. The independently enforced affected-project matrix and normal backend regressions remain required. JSON authentication adds explicit out-of-timing process/OS-cache activity; OS page cache is not flushed. These are fresh logical caches, not host-cold or 500-ms qualification.

Only strict TypeScript checks and mock-executable tests qualify this prepared driver locally. Actual source-bound builds, runtime preflight, GNU-time RSS execution and the complete 916-process campaign remain subject to root review and a separately authorized Actions dispatch.
