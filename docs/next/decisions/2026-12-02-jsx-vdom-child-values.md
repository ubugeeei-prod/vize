# JSX mixed children and slot return values

The client VDOM slice of [#12322](https://github.com/ubugeeei-prod/vize/issues/12322)
uses renderer child normalization for plain JSX expression values next to text,
and for plain slot function returns. Booleans and nullish values render nothing,
arrays render their children, and VNodes retain their DOM. Both native and Babel
compatibility modes use the existing complete patching path for these roots.
Source-mapped output and the native L2 output agree.

The native L1→L2 lowering admits these values as `ChildValue`, including mixed
children and value-returning slot templates. String-literal slot returns stay
text. Nested JSX expressions still require their own render-expression slice.
Vapor and both SSR lowering contracts stay unchanged.

## Functional evidence

The [comparison receipt](../plan/jsx-mixed-child-values-20261202.json) compares
frozen main `4a5515f110d01f8a7638e657203c3e0c924112a3` with this implementation:

- All 167 mounted rows retain identical reference compiler code and traces.
- All 165 executed Vapor traces remain exact; two typed refusals are unchanged.
- VDOM equivalence with the pinned Babel reference improves from 85/97 to 92/97.
  No formerly equivalent row diverges; no row gains a divergent observation field.
- The optimized Babel slot row retains its primitive-slot and header-update
  differences. Its differing fields narrow from DOM, text and element identity
  to DOM and text. The reference output is unchanged.
- A dedicated mounted test exercises 24 native/Babel and mapped/unmapped
  configurations across ten value/update phases, checking complete DOM, element
  identity, getter counts, disposal and parent block ownership.
- The new four-target compiler packet changes only VDOM. Vapor, VDOM SSR and
  Vapor SSR are byte-identical to the frozen-main packets.
- Historical nested runtime packets remain intact; additive VDOM successors
  record the intended normalization changes and complete source maps.

## Optimized performance

The [measurement summary](../plan/jsx-mixed-child-values-performance-20261202.json)
links the SHA-256 authenticated, byte-identical [complete raw packet](../../../tests/_fixtures/performance/jsx-mixed-child-values-20261202.raw.json). The measurements
use the same `child_value_profile.rs` observer for frozen main and this change,
with the shipped release profile: optimization level 3, fat LTO and one codegen
unit. Twelve randomized A/B pairs and six A/A controls cover three workloads
and all five configurations. Each side has three samples of 500 complete
compiler calls. The source identity, complete output hashes, binary hashes,
host, observer hash and every raw timing are retained.

| Workload     | Native VDOM | Babel VDOM |  Vapor | VDOM SSR | Vapor SSR |
| ------------ | ----------: | ---------: | -----: | -------: | --------: |
| Plain        |      1.0028 |     1.0040 | 1.0025 |   0.9985 |    0.9892 |
| Mixed text   |      0.9630 |     0.9528 | 0.9959 |   0.9956 |    0.9863 |
| Slot returns |      0.8900 |     0.8749 | 0.9795 |   0.9863 |    0.9985 |

Numbers are median paired head/base latency ratios. Mixed-text VDOM improves
about 3.7–4.7%; slot VDOM improves about 11.0–12.5%. The plain VDOM 95%
intervals include 1, and no measured row shows a resolved slowdown. A/A controls
record the local variation; unchanged Vapor/SSR output does not establish an
independent backend speedup. These are local macOS release-profile observations.
Actions qualification, including the standing instruction ceilings, must pass
before merge.
This slice does not close #12322 or the overall JSX migration gates.
