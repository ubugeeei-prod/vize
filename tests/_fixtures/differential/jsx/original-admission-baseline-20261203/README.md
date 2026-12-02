# Original JSX public packets

`packets.json` and `receipt.json` are unmodified copies of the authenticated original-source replay from Actions run [46984215718](https://github.com/ubugeeei-prod/vize/actions/runs/46984215718), artifact `15661930034`.

| File | SHA-256 |
| --- | --- |
| `packets.json` | `057e880d3fdca6d8026cd0032f0d1699c088611a5afea13424ccae8056ac120a` |
| `receipt.json` | `df9fa3f34325bdf49caf21c1f295437da6b43be533e8520b27d6b478320f2900` |

The receipt identifies the physical runtime at `640a99f5625fd56886aaf2234baeb5db380372ce`, source tree `f3acb5eab85933160eafb049f044261ac3e4e519`, corresponding to original `609a688ae09c01a52a3c2ffa22c2acef742691d1`. It records 20 public compile packets and JavaScript syntax checks, without running their runtime semantics. It provides no performance, shipping or merge qualification.

The ordered inputs are five exact sources × Native/Babel × unmapped/mapped. No row can be omitted, substituted or reordered. The comparison helper authenticates both files before exposing the inputs and applies this finite policy:

- All 10 Babel rows and all eight formerly accepted rows retain the complete actual public object and own-key order. Four rows belong to both groups, giving **14 distinct exact rows**. Existing Babel diagnostic/code packets remain exact, including their original syntax failures.
- Four Native rows for `original-v-once-three-parameter-call` and `disjoint-supported-and-error-roots` preserve all diagnostics, warnings and scoped styles, publish empty code, and omit the map property entirely. No fatal partial module is published.
- Two Native rows for `original-call-without-v-once` are intentionally promoted to a nonempty module with no errors/warnings and successful Node syntax status. The public facet set/order and scoped styles remain exact. The mapped row retains exact authored `sourcesContent`, source/file/version and map facet set; generated mappings/names may change.

The controller retains raw syntax stdout/stderr before decoding. Its absolute stream paths are not compared with the original runner's paths. All 20 rows are compared, with failures accumulated before rejection. The accompanying mutation tests use explicitly synthetic candidate packets; they are not current compiler captures and do not establish runtime behavior.
