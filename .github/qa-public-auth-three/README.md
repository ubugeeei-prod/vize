# Three independent authenticated public consumers

This private diagnostic revision is prepared for review. It does not authorize a
Source Full, an official cut, publication, or a dispatch. There are no defaults
for version, candidate, source, or the consumer custody plan. The release owner
must review the concrete head and actual plan after publication before running
the existing manual workflow once on this dedicated ref.

The workflow executes one Ubuntu 24.04 / Node 24.14.0 job. The original three
native/fresh-install job definitions skip for `target=darwin-arm64` and
`host_only=true`. No Vize source package is built or substituted. Only a normal
fresh npm installation of exact public Vize packages, Vue 3.5.45 and the public
standard TypeScript SDK 7.0.2 is used. The independent Go77dd host is reused from
the previously qualified remote provider artifact, with no rebuild or fallback.

## Explicit reviewed inputs

Provide `public_version`, `release_candidate`, `release_source`, `public_plan`
and `public_plan_sha256`. `public_plan` is the exact UTF-8 JSON text whose SHA256
is supplied separately. See `custody-plan.example.json` for its schema. Every
placeholder intentionally fails validation. This is a newly reviewed **consumer
custody plan**, not a claim that the official release plan has these fields.

The actual official `vize.releaseProducerCandidate.v1` record contains the run,
attempt, workflow head, version, candidate, source, and native manifest/inventory
Git blobs. It does not contain npm SRI. The native `vize.nativeBuildReceipt.v1`
contains checkout candidate, version, target, image SHA/size and build token.
Their source contracts are copied as non-executed text under `source-contracts`.
The supplied artifact IDs/digests must be observed from the actual successful
official main Release run. Missing original producer evidence blocks execution.

The outer gate authenticates tag -> exact candidate -> sole source parent and
the required completion7ae, protocol7/platform2e57 and call69/75e merge ancestry
against that frozen source. It authenticates the original official producer
artifact and Linux GNU native artifact ZIP digests, producer schemas, native
image/token and tagged native manifest blob. The standalone CLI has no separate
CLI receipt: its source custody is the exact official native-job artifact,
alongside the authenticated NAPI receipt. This boundary remains explicit.

Each product registry metadata/lock entry must match its exact reviewed observed
SRI, version and canonical npm registry URL. A present product `gitHead` must
equal candidate; absence is recorded, never invented. Whole archive SHA512 is
verified, all regular tar members are matched to installed bytes, and platform
root `vize` must be mode755 and Linux x64 ELF. Its bytes and the root `.node`
must equal the actual official native artifact. An isolated inspection process
must load exactly that `.node` and return the producer build token. The Node CLI
wrapper is authenticated separately from standalone Rust. All transitive product
lock rows require the same release version, registry URL, SHA512 and no links.
No registry version string alone is described as independent source attestation.

## Independent behavior boundaries

| Profile | Public Vize entry | Checker | Frozen behavior |
| --- | --- | --- | --- |
| `node-wrapper-default702-call69` | Node wrapper + actual mapped public `.node` | public default7.0.2, exact4f2 | unopened/opened call hierarchy, two sessions with `/proc` identities |
| `standalone-default702-completion10` | npm platform-root Rust `vize` | public default7.0.2, exact4f2 | completion10, including untitled4, strict framing and cleanup |
| `standalone-go77dd-protocol7` | same authenticated npm platform-root Rust | independent authenticated77dd | original2 diagnostics and complete native protocol7 wire witnesses |

Copied runtime, parser, transport, fixture and portable proof files are unchanged
from the supplied frozen bundles. Their full original file manifests are retained
in `frozen-bundles.json`; non-executed historical diff headers/local-path metadata
remain in the original immutable bundles and are represented here only by hashes.
No runner has been rewritten to accept a new provider layout. The call69 runner's
flat package-root assumption is an explicit outer-owned fresh npm layout guard.

Outer receipts always retain `source` as the frozen sole parent and `candidate`
as the official tag commit. The completion owner's `--source` argument receives
the authenticated tag commit; its frozen `identity.releaseSource` field therefore
contains that tag SHA. Protocol7's `config.releaseSource` receives that same
authenticated tag commit, as confirmed by its owner. Each envelope states the
field/value/semantic explicitly. Required
merge containment is checked against the actual frozen parent in the outer gate.
Frozen completion10/owning71 source148 is never promoted to whole150 qualification
for external14488/merge722f; Source Full150 and native-issued64 have separate
evidence. These profiles also do not accept the unfinished Nuxt14493 cohort.

Go provider artifact15926351129 is authenticated by run47504177582/headc96,
ZIP949531..., inner tar494cb6..., binary77dd/36,698,345B/mode755/7.1.0-dev,
and all108 adjacent library files plus the unchanged authenticated receipt.
The root-reviewed original source/tree/toolchain qualification is recorded
separately from the consumer's independent downloaded-byte authentication.
It is never substituted for public default7.0.2, Nodewrapper or whole-product
native qualification.

## Evidence and failure handling

The token is held only by the outer GitHub read-only metadata/download code.
All npm, product, SDK, validator and browser-free child environments remove
GH_TOKEN/GITHUB_TOKEN/npm credentials and inherited provider overrides. Product
bytes are checked again after execution, including failure paths. Common custody
failure produces three blocked independent receipts. Go transport failure blocks
only its own profile; the two default-SDK profiles can still produce evidence.
No arbitrary nonzero or skipped profile counts as success.

The always-upload raw artifact retains original stdout/stderr/status, lock,
registry HTTP/metadata, source/producer receipts, authenticated archives and
member inventories, actual loaded images, complete frozen wire evidence and
profile envelopes. It remains remote. A separate small metadata artifact contains
summary, source/Go custody, three envelopes, and raw artifact ID/service digest.
No local large archive download is needed for review. Validators test path/type,
duplicate/ambiguous/missing member, digest, source and profile tampering using
only built-in Node/Python facilities. Source/Full/cut authorization remains null.

The public tag is read through its explicit `refs/tags/v<version>` reference.
Annotated tags are bounded, checked and peeled to the exact candidate before
checking its sole parent. A same-named branch cannot satisfy this gate. ZIP
member source names must equal the parser's interpreted names before canonical
path validation. The latter regression uses plain metadata; the earlier peer
filename sample remains prior evidence and is not regenerated or replayed.
The hosted entry point explicitly selects only four Python groups: regular
archive bytes/modes, canonical path strings, a regular ZIP plus oversized fake
metadata, and the source-name fake metadata check. Their names and status are
recorded in the authority receipt. The other two archive-construction groups
remain historical source and are not invoked by this workflow.
