# Prepared public core regression payload

This directory is `PREPARED_NOT_EXECUTED`. It has not run Vize, a TypeScript
SDK, an install, a build, a download or a workflow. It does not authorize a
source Full, release cut or public acceptance. Those fields remain null in the
preparation manifest. A reviewed outer hosted workflow must supply the exact
public version and its authenticated consumer receipt before execution.

```text
CORE_PUBLIC_AUTH_RECEIPT=<outer-authentication.json>
CORE_PUBLIC_AUTH_RECEIPT_SHA256=<sha256-of-that-exact-file>
node <payload>/run.mjs <FRESH_CONSUMER_ROOT> <EXACT_VERSION> <NEW_OUTPUT_DIR>
```

Runtime is deliberately limited to hosted Linux x64, Node 24.14.0. The fresh
consumer must be below `RUNNER_TEMP`, outside the repository. Projects are
created beneath that consumer, so Vue and `package:vize` resolve through its
ordinary `node_modules` ancestors. No repository packages, source-built product,
replacement native image or global SDK fallback is accepted.

## Caller authentication contract

The receipt must use `vize.public-artifact-authentication.v1`, with
`authAccepted: true`, the exact `version`, `candidate`, frozen sole-parent
`source`, `planSha256`, and `productBuilt: false`. The payload checks:

- `sourceAuthentication.tag` and `tagReference.commit` equal candidate, the
  explicit tag reference is `refs/tags/v<version>`, and `soleParent` equals source.
- `ancestorGatePassed` is true and `requiredAncestors` includes all nine exact
  merges listed in `source-pins.json`. The reviewed outer caller performs those
  GitHub comparisons and authenticates the producer records and normal archives.
- The native receipt binds candidate/version/Linux GNU and the actual loaded
  public NAPI image by size and SHA256. This is separate from the SDK profile.
- `installedAuthentication.root`, lock identity and direct package manifest/
  integrity records match the actual fresh consumer. Its `packages` map must
  cover every direct dependency below, with the existing generic `manifest`,
  `version`, `integrity` and `installedMembers` identity records.

Exact direct dependencies are Vize's `vize`, `@vizejs/native`, and
`@vizejs/native-linux-x64-gnu` at the supplied release version; Vue,
`@vue/compiler-ssr`, and `@vue/server-renderer` at 3.5.45; `typescript` and
`@typescript/typescript-linux-x64` at 7.1.0-beta; and `lightningcss` at 1.33.0.
Every Vize package in the lock must use the same supplied version, public npm
registry URL and integrity, without local links.

The standard public beta executable is independently pinned to
`a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70`,
24,522,912 bytes. The SDK's `package/lib/tsc` is distinct from the public JS
launcher. The actual `.bin/tsc` must resolve to the authenticated `typescript`
`package/bin/tsc` member, with manifest `bin.tsc` exactly `bin/tsc`. The launcher
and `package/lib/tsc.js` dispatcher must each match the outer receipt's exact
installed member realpath, hash, size and mode. Both command and SDK must return
the same exact quiet `Version 7.1.0-beta` output. Ordinary package subpath
resolution from the dispatcher must select that SDK; a declared exports boundary
is recorded explicitly if that public subpath is unavailable. This does not
invoke a private resolver or attest an OS child execution. There is no required
`installedAuthentication.betaSdk` field; the generic authenticated package/member
records provide these separate bindings. This is a normal published 7.1.0-beta profile,
separate from the 7.0.2 CLI/LSP profile and custom Go77dd/04 qualification. An OS
per-process SDK capture and upstream source attestation are not claimed.

## Exact fixed cohorts

There are eight cohorts and 74 expected observations:

- Computed ownership: eight complete linter packets, eight intended errors.
- TS/TSX props: default35 files/27 errors, shallow7/5, warning1/one warning,
  disabled1/zero. Arrow setup: default6/5, shallow6/3, warning1/two warnings,
  disabled6/zero. Each packet includes every message, location, help field and
  zero-error control, compared structurally in full against the original owner
  expectation constructor.
- CJS provenance: all26 complete packets, 15 intended errors and 11 clean cases.
- Singleton/model macros: 16 singleton and 12 duplicate-model pipeline cases,
  exact error arrays, empty code and warnings. The valid model SSR control must
  equal the entire pinned module, SHA256
  `52807a4c22adf3fa5cd3e4beaa1072786907d1b15ef4653dd1bc7bd4dd3d348d`.
- Both CSS fixtures: exact48/125 output bytes on all three writes, write0,
  finalcheck0 and the unchanged LightningCSS1.33 literal-value oracle.
- Required slot payloads: both noImplicitAny settings, each with the complete
  Missing/Spread diagnostics and a valid-only zero-diagnostic control. Exact
  TS2741 starts/message, exit2 for positives, exit0 for controls, stderr empty.
- Slot names: all36 SFCs under LF/CRLF and both noImplicitAny settings. Each
  condition must contain exactly the source-pinned26 code/file/UTF16-start
  tuples, exit2 and empty stderr. Full messages and end spans are deliberately
  not compared because the source regression does not pin them. Whole stdout
  and every generated project byte/hash are retained.

The original90 fixture bytes and four owner verifiers/capture adapters are
copied unchanged. Their portable Git/blob/SHA provenance is in
`source-pins.json`, alongside the ec6 slot-name37-input manifest contract. The
published0.843 baseline70 observations remain separate immutable evidence.

## Failure and evidence behavior

All cohorts are attempted after common authentication. Captures run every
linter mode before strict acceptance, and every macro case has its own bounded
child worker so an API exception or process failure cannot suppress the remaining
macro cases. Raw stdout/stderr bytes, command status/signal/error, complete JSON
and native object V8 records are preserved. Projects and copies remain available
on failure. Incomplete inventories, timeouts, unexpected stderr, changed package
identities, parser errors and arbitrary nonzero exits never count as acceptance.

For CSS formatting only, exact source-defined normal stderr progress is required
for the first write, unchanged repeated writes and final check. The reformatted
path must be the independent fixture path. Empty stdout, normal execution and
valid UTF-8 remain mandatory; additional stderr is rejected. All exact48/125-byte
outputs, literal values, three writes and final checks remain unchanged.

The copied owner verifiers remain provenance; the runtime uses their unchanged
capture adapters and a separate strict comparison stage. The transport wrapper
adds bounded calls and lossless raw-byte records. No archive processing exists
in this payload. Pure metadata/diagnostic/packet controls can be checked with
`node --test <payload>/checks.test.mjs`; they do not run products or SDKs.

This payload does not accept call69, completion10, protocol7, current whole LSP
inventory, Go77dd source qualification, Nuxt, Pkl or whole-product behavior.
