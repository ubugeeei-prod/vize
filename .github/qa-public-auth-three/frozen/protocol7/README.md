# Public Vize + qualified Go host: original unfinished-script wire cases

Prepared for release handoff only. No public executable, Go host, package install,
native build, or Actions dispatch was run while preparing this bundle. Parser
checks replay existing raw bytes. The first execution belongs to the release
consumer job and must retain its own result; the historical source proof below
is separate.

## Required identities

- Linux x64; Node 24 or newer, with native TypeScript stripping enabled.
- A fresh **published** `vize` package and its actual Linux native executable.
  The existing release authentication gate must first establish the exact registry
  version, integrity/digest, immutable tag/source, and source ancestry containing
  merge `2e57a85d5ed5f1388def8eca69e557659337d251`. Supply that gate's JSON receipt
  and SHA256 in the config. This runner binds those bytes but does not replace
  registry/tag/source authentication. A source-built `-dev` executable is refused.
- Qualified host: `microsoft/TypeScript`
  `d6c4afddb2c55f4a9dea7b59293a99a8fdea1799`, **not** typescript-go.
  Exact Linux executable SHA256
  `77dd575e73107c00cc95cbccc3764ab7210089b5634f75e219b61632bd5d230b`,
  36,698,345 bytes, `Version 7.1.0-dev`.
- All upstream `tsc/internal/bundled/libs/*.d.ts` must be adjacent to the host.
  The host was built with `noembed`; omitting adjacent libraries invalidates this
  profile. The library receipt must match both the exact existing upstream
  checkout and the copied files, not merely self-report their current hashes.

Use an already retained qualified host and checkout where available. The existing
producer recipe, for a future explicitly authorized producer job, is
`.github/workflows/04-content-mapper-conformance.yml` at the source below and
`tools/ci/workflows/04-content-mapper-conformance/scripts/build-exact-upstream-tsgo.sh`:
checkout the exact upstream SHA, setup Go from `tsc/go.mod` (qualified execution
used Go 1.26.6), then from `typescript-content-mapper/tsc` run
`go build -tags=noembed -trimpath -o "$RUNNER_TEMP/tsgo" ./cmd/tsc` and
`cp internal/bundled/libs/*.d.ts "$RUNNER_TEMP/"`. Authenticate the resulting
binary against 77dd before using it. Building another host does not acquire the
qualified identity by version alone.

Create the library receipt without building or executing native binaries:

```sh
node make-libraries-receipt.mjs /exact/existing/typescript-content-mapper /qualified/tsgo /qualified/libraries.json
```

## Run after the public cut

Copy the entire bundle, authenticate its SHA256SUMS against the handoff, fill
`config.example.json` with concrete authenticated paths/digests, then run:

```sh
node verify.mjs --parser-check
node verify.mjs config.json
```

The output directory must be new or empty. Preserve the complete directory with
`identity.json`, `result.json`, both LSP directions, stderr, every decoded message,
and all native-proxy process/stdin/stdout/stderr bytes as an always-upload artifact,
even on failure. `result.json.behaviorAccepted` is necessary but does not alone
satisfy the separate external public-artifact authentication gate.

`original-inputs.json` contains the **five original effective project inputs**:
Parent.vue, Child.vue, the small Vue package/type fixture, and tsconfig.json. This
intentionally preserves the original controlled Vue declaration fixture rather
than claiming real Vue package coverage. Whole input bundle SHA256:
`b7320de07c5f04c5e674c8d89bf5f69bf1a8db20e153236c1046cd2ab11dde40`.

The only generated project input is the same runtime profile used by the original
Rust fixture: `vite.config.mjs` with `vue.typeChecker.corsaPath` pointing to the
transparent native proxy. Initialization is exactly
`{lint:false,ecosystem:false,typecheck:true}`. No historical source or diagnostic
expectations are rewritten.

- `syntax`: didOpen v1 must produce exactly TS1434, range `(6,2)..(6,5)`.
- `carry`: didOpen v1 must produce TS2322 and TS6133, both `(6,8)..(6,13)`;
  didChange v2 inserts `"  cou step;\n"` at `(6,0)` without saving to disk.
  The complete v2 vector must be TS1434 `(6,2)..(6,5)`, then the same TS2322 and
  TS6133 moved to `(7,8)..(7,13)`. Messages/source/code match the unchanged original
  Rust assertions; diagnostic order and cardinality are exact. Full raw objects
  are retained in addition to the original source/code/message/range projection.

The runner additionally requires a clean shutdown/exit, complete LSP frames, actual
77dd native API frames with a protocol-7 getSourceFile response, all three compiler
diagnostic methods using exactly one `files` entry and no `file`, and `/proc`
evidence that the authenticated published executable directly owns the proxy.
This prevents an unrelated stock SDK or a matching fallback vector being credited
as protocol-7 public acceptance.

`lsp-wire.ts` and `lsp-types.ts` are byte-identical copies of the existing source
parser, SHA256 pinned in `bundle-pins.json`; its 16 MiB limit is unchanged. Native
API payloads are captured without rewriting. No normalization or code allowlist
can turn unexpected diagnostics into acceptance.

## Source proof and scope

Historical actual source `341b8b2251c4a02ebcfab156282739a4dbf8ceed`, run
`47492278028`, artifact `15920604908`, passed 24 native observations (original five
cases plus observer, direct/wire, qualified 77dd/original 4f2), ten decoder tests,
and one selected-files/foreign-file negative control. The later merged head
`bb91a449102a351690b1adb3ef885e4b327b20f4` changed only one redundant ordinary
manifest row; source/tests/inputs/profile bytes were bound to 341 and fresh CI
passed. Copies of those source receipts are included. These are source evidence,
not execution of this new public runner.

The exact closed profile is copied to `source-qualification-profile.json` from
`tests/_fixtures/differential/typechecker/manifest.json` at bb91. Its ID is
`typechecker/protocol/snapshot-source-text-7-14466`, qualificationCredit remains
**false**, and closure SHA256 is
`5a3ac0e0a192464b343f738b7aaacc75f5ecaddc5c534bf306057c94cb6cc968`.
The five binary/Unicode ABI inputs, three production source pins, eight test
selectors, unchanged laws, and historical frozen-byte pins are all retained there.
If claiming that exact closed source profile at another source, first run the
existing fixture gate and prove these bindings; this public behavior runner does
not grant that qualification. Do not repin old authorities to a new source.

Stock native 7.0.2 has SHA256
`4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4` and already
passed the original cases before this fix. Ordinary public acceptance with that
SDK therefore cannot prove protocol-7 support. Keep it as its own release gate.
CM41 full conformance is another independent source gate; neither this bounded
public check nor the historical native run is a substitute.
