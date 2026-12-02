# Offline prospective registration preparation

`prepare-registration.ts` performs preparation verification and writes one
immutable global family16 registration artifact. It does not run a normal CLI,
version probe, formatter, compiler or measurement. It has no automatic CLI entry
point. Importing it does not generate seeds or write files. No actual campaign
seed or registration was created to develop this helper.

The original native `4b08aaa` files and the frozen family16 module remain unchanged.
This helper owns **formatter payload v2 validation**. It never invokes the old
native-v1 artifact verifier to qualify v2; that source is retained/hash-bound only
as the preserved original custody contract.

## API

```ts
const prepared = await prepareRegistration({
  driverSourceSha, driverRoot,
  sourceRoots: { base, F4, F5 },
  artifactOwners: { base, F4, F5 },
  frozenFiles,
  freezeManifest: {
    correctnessProtocolSha256,
    workloads: {
      c2: { definitionSha256, configContextSha256, sfcCount: 1000 },
      'optional-observer': { definitionSha256, configContextSha256, sfcCount: 1000 },
    },
  },
  outputDirectory,
  neitherCandidateHasStarted: true,
}, {
  drawSeed: makeOsSeedSource(), // ONLY in the explicitly invoked future preparation
});
```

All paths must be absolute. The output parent must already exist; the output
directory must be fresh and physically outside all source/driver/artifact owners.
The production inspector reads actual source roots with read-only Git commands
and reads lock/manifest bytes. It requires exact clean HEAD/tree identities and
checks untracked, nonignored files as well as tracked modifications. The driver's
historical Cargo.lock is unconstrained because the driver is not compiled.

Optional dependency seams are `family16` (caller-supplied imported functions from
the same frozen module) and `inspectSource` (deterministic synthetic inspection
in tests). Production should omit the inspector seam. The family module's file
hash is checked even when its imported functions are supplied. Otherwise the
helper dynamically imports the hash-verified file. Structural interfaces keep
the helper portable; there is no runtime dependency on a scratch absolute path.

`makeOsSeedSource()` returns an explicitly opted-in closure using OS-backed
`crypto.randomBytes(32)`. The helper requires `drawSeed`; there is no implicit
entropy default. All verification happens before its four calls. Tests inject
fixed synthetic values, never call `makeOsSeedSource`, and never call any binary.
Invalid or duplicate seeds reject without automatic replacement/retry.

## Exact artifact and source checks

The reviewed references/trees and four fixed lock hashes are exported as frozen
`SOURCES` and `SOURCE_LOCKS`. References are:

- base: `609a688ae09c01a52a3c2ffa22c2acef742691d1`
- F4: `71d4356244d8d5e1f09df790bc06c3e684c3ac5e`
- F5: `6b8c3c1f4b563abe6933e292deb413e222fdea80`

Every source must match the exact reviewed tree and all four locks:
`Cargo.lock`, `crates/vize_incremental/providers/graph/Cargo.lock`,
`editors/zed/Cargo.lock`, `tests/formal/creusot/Cargo.lock`.

Every prebuilt payload must use schema
`vize.normal-cli-qualification-payload`, **version2**, correct variant and
base/head role, exact source/tree, and the complete exact `sourceLocks` map.
Native-v1 payloads fail rather than being relabeled. The four original payload
files (`vize`, `build.json`, and both complete build logs) must match their exact
recorded sizes/hashes with no missing/duplicate names.

The untouched original build receipt must bind the same source/tree/binary and
actual source manifest hashes. It must show an empty target, fresh normal Cargo
artifact, allocation=false, normal default/glyph/maestro features with no profiling,
ci-opt optimized non-test/non-debug profile, pinned Rust1.100.0 and the unchanged
normal thin-LTO/16-CGU command. Payload recipe fields must equal that receipt.
All three artifacts must match compiler/profile/features/environment completely.
No original receipt/log is rewritten, copied or patched.

`frozenFiles` maps roles to `{path,sha256}`. Required roles are:

- `familyModule`, `generator`, `observationHelper`, `cacheHelper`,
  `nativeArtifactVerifier` (their known reviewed hashes are enforced)
- `transport`, `protocol`, `formatterBuilder`, `collector`, `registrationHelper`
  (caller-reviewed hashes are mandatory; registrationHelper must bind this module)

Optional roles are `orchestration`, `inputPreparation`, `measurementController`.
Include them whenever they are executed. All remaining tracked code is anchored
by the actual clean driver HEAD/tree. The generator hash is fixed to
`05b0e726cf92f18895fd044c5296072104576fc7ed2e430c5d48e296f1a3b1c8`.
The family module is fixed to
`8b7e5db21f3d8bf746f9449918311a24e2e47ef66ebbdac0ff2408afb817f36e`.

## Output and custody

After validation, four independent seed draws populate F4/F5 schedule/analysis
bindings. The complete preparation manifest includes frozen family policy,
correctness/workload protocol, driver and all three exact source/tree identities,
lock maps, source inspections, payload/receipt/log/binary hashes and frozen code.
Its hash becomes the family registration's `freezeManifestSha256`.

The helper rechecks code, driver and all source/artifact bytes after seed draws
and before writing, then exclusively creates:

```
outputDirectory/
  manifest.json
  registration.json
  SHA256SUMS
```

Files are read-only and the completed directory is read-only. The returned object
contains `registration`, `registrationSha256`, `manifestSha256`, `manifest` and
the physical `directory`. It contains **no qualified/status verdict**: this is
prospective registration, not completed correctness/performance evidence.

The caller must upload the entire artifact, preserving bytes/hashes and trusted
custody, **before either B**. Read-only permissions and boolean assertions do not
prove upload ordering. Separate host calibration/CPU/repetition plans freeze
before their own B using the family16 module. This helper supplies no host
measurement or calibration and never compares medians from different hosts.

Any validation or write failure is HOLD. Partial write evidence must be retained;
the helper does not delete it or automatically retry. Existing owners are rejected
before consuming further seeds. There is no favorable retry or qualified fallback.

## Validation and disk scope

Tests use tiny non-executable synthetic artifact text and an injected source
inspector/seed source. They cover native-v1 rejection, source/tree/binary/profile/
recipe/features/compiler/environment/lock/hash faults before seed calls, mutation
during seed generation, duplicate/invalid seed rejection, immutable overwrite,
receipt preservation, and workload/correctness/pipeline bindings. Fixture writes
are bounded below1MiB per run and all temporary fixture trees are removed. The
persistent helper/test sources total about35KiB; no worktree/download was created.

With Node26, TypeScript6.0.3 and @types/node25.9.2 on PATH:

```
npm run typecheck
npm test
```

Only local development dependency symlinks refer to the existing dependency
store; the helper runtime uses Node builtins and the supplied frozen family module.
