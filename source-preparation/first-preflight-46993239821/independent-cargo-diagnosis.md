# Independent read-only Cargo diagnosis

Run46993239821, attempt1, workflow head
`5c5649a9163000cf46fc0af43afbd025c156ec79`, source capsule
`2549cb28188f3dd5c91393fac9ff63f78f7683a2` /
tree`2bfb21a4a5bf1c3c50e19f408c5fc028b13001f6`.
Captured manifest SHA256:
`f8f3ba5ac21065716aae183601ee1a17ac45c8b25d1576df53d342ed7d0624db`.

No frozen source, raw receipt, build or product process was changed/re-executed.
This finding does not relabel the failed lane or authorize a retry.

## D-C instruction Cargo JSON

The actual instruction Cargo process exited0 without a signal/process error,
emitted262 JSON records (32 build-script events), and ended with exactly
`{"reason":"build-finished","success":true}`. Its complete raw stdout SHA256
matches the saved OS completion receipt:
`59bef0568822c402ffc55edc61839942f8b14f85758d878188d915eab4eb5f51`.

Line166 is the build-script event for
`registry+https://github.com/rust-lang/crates.io-index#gungraun-common@0.1.0`.
Its `env` includes `["__GUNGRAUN_COMMON_TARGET_ABI", ""]`. Both entries are
strings. The second is an empty ABI string, a legitimate environment value.
No environment pair in either D-C Cargo stream has a nonstring element or
incorrect length. This is the only empty pair member in the instruction stream.

The frozen parser tools/cargo.mts:100 calls the generic `strings()` guard for
both members, which forbids empty strings. Hence the actual refusal
`build script env[1]: string required` is a parser-contract error after a
successful build. The bounded suggestion validates array length2, nonempty
string key, string value with empty permitted. It changes no generic string
guard, source/feature/profile/status/artifact checks or other Cargo record kind.
The adjacent patch is a suggestion only. The adjacent five pure controls cover
this exact raw pair, ordinary values, empty keys, malformed tuple shape/arity
and nonstring values without coercion.

## Independently accepted D-C native sub-result

Native Cargo exited0, emitted225 records (26 build-script events), no empty or
nonstring env member, and a final successful build-finished record. Complete
raw stdout SHA256:
`b898fe9bcac78a2186d8132e8c1c33a6c4abd5eebd2658a45b67f374d4d0ffdf`.
The frozen `cargoArtifacts()` accepts that full actual stream and matches the
saved real artifact receipt.

The captured validation stdout has13 complete JSONL lines: one process header
and12 actual D rows. Existing frozen `validateOutput()` independently accepts
all12 full input/options/output/work hashes, source-derived closed shapes,
positive work/owner controls and zero measurement windows. Validation receipt
SHA256:
`3e7eefac39ece6bb84c6902fa893242c5682a83527ac7c3f82c384def2f3548b`.

The copied actual x86_64 ELF has5,489,328 bytes and SHA256
`c8fedf38aeb2198505c907ac32dcbc879a077a5050f60f61944d2463ee9345ed`.
Its bytes match the build identity. Full B/C source before/after inventories,
every manifest-pinned source hash, complete pin/tool snapshots and the native
target-cleanup durability hashes independently agree. Source-after file SHA
`555dc856d6fbcbdb6468574d90e23ecd65b2c80c93d440d019074b56ef124975`;
pins-after SHA`22655a3613404cf1d0e40803e2d6dad46f14dc0fa1b17ff5d43a98f140198069`.

This establishes the bounded native12-cell sub-result only. The D-C lane remains
failed/unqualified: its instruction artifact/validation was not accepted after
the parser stopped. No full12-build,328-row, performance or broad completion
credit follows from this sub-result.

## B full metadata differences

Independent full structural comparison using the frozen typed path projection
confirms exactly5 D-B,14 S-B and20 Q-B differences. Every difference is a
source-package `readme` field from expected null to actual `README.md`. No other
field/version/feature/dependency/target/cfg change appears in these comparisons.
All affected READMEs are tracked in each actual B source-before inventory with
exact Git OID/SHA256, and their owning Cargo.toml files have no explicit readme
declaration. This identifies Cargo default README discovery changing with
source materialization; it is consistent with the sparse preparation checkout.

Raw metadata SHA256s:

- D-B: `7cb559032ff04464af4c06c3854105c13ce2f9cc099653bc412fce9f2f9a30c7`
- S-B: `0f5b7ab6974e427906c1a5e0b2bb53908fba59029a422250fb8c6b2e1e4450f0`
- Q-B: `c45e48d30cb3e41c474348c152d8f54ac4eb742b9a2184caca6ea7a0db99b88c`

All three metadata commands exited0; each raw hash matches its saved completion.
The retained `*-full-metadata-diff.json` files preserve every differing path.
Repair the exact preparation source materialization and regenerate reviewed
graphs; do not drop/ignore/canonicalize-away `readme` or edit observed fields to
make the failed comparison pass. All original failure receipts remain intact.
