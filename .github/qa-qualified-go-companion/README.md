Exact upstream Go companion producer
===================================

This independent manual diagnostic builds only microsoft/TypeScript at
d6c4afddb2c55f4a9dea7b59293a99a8fdea1799. It does not build microsoft/typescript-go,
install or build Vize, change main/required CI, or start a release. One Ubuntu24.04
job uses Node24.14.0 and Go1.26.6; the existing three native/fresh-install job
definitions skip with target=darwin-arm64 and host_only=true.

The copied original04 recipe is unchanged from Vize ec6ca6392336db1b30fb6ad25f19fb3763fed366.
It runs from the exact checkout's tsc directory:

    go build -tags=noembed -trimpath -o "$RUNNER_TEMP/tsgo" ./cmd/tsc
    cp internal/bundled/libs/*.d.ts "$RUNNER_TEMP/"

The first post-build binary operation records bytes/mode/SHA and requires exactly
36,698,345 bytes with SHA77dd575e73107c00cc95cbccc3764ab7210089b5634f75e219b61632bd5d230b.
Only after that gate may the binary execute --version, requiring Version7.1.0-dev.
Version alone never qualifies a different binary. Source commit/tree/clean status,
module identity, safe Go environment fields, actual toolchain executable identity,
flags and all command stdout/stderr/status are recorded. The source remains clean.

Libraries are copied adjacent to the actual binary by the original recipe, checked
against the exact checkout, and staged together. The provided
make-libraries-receipt.mjs is copied unchanged. It authenticates the complete tracked
upstream declaration set and the staged binary. Additional metadata records every
source/build-copy/provider path, byte length, SHA and mode. The provider tar preserves
the executable mode and keeps provider/tsgo adjacent to provider/lib*.d.ts and its
library receipt. A failed attempt remains unqualified even if a raw bundle exists.

Two separate always-upload artifacts enforce the storage boundary:

* Large go-companion-provider contains only the mode-preserving provider tar.
  Keep this artifact in Actions; do not download or build the compiler locally.
* Small go-companion-metadata contains source/tree/toolchain/flags, binary and all
  library identities, library receipt, script sources and producer logs. The provider
  upload's artifact ID/URL/digest and tar SHA are linked here. Local verification
  downloads only this small artifact; no binary or declaration bodies are included.

A later hosted consumer must require qualified=true and a valid provider artifact
link, authenticate its artifact ZIP digest and tar SHA, then reauthenticate the
extracted exact binary, adjacent library set and unchanged library receipt before
use. This is an external companion provider, never a Vize product binary or evidence
of public fixed-package acceptance. There is no alternate build, provider fallback,
automatic retry, npm install, Cargo build, or product compilation in this job.
