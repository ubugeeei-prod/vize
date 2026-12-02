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
- All 167 Vapor traces remain exact.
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

The optimized before/after observer `child_value_profile.rs` covers plain,
mixed-text and slot workloads on native VDOM, Babel VDOM, Vapor and both SSR
targets. Actions qualification and performance evidence must pass before merge.
This slice does not close #12322 or the overall JSX migration gates.
