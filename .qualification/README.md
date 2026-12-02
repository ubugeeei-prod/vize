# Focused Canon correctness preparation

This validation-only controller targets exact source `f4c8e7ab395a932c95359210d0cc10292ac828c2` and its frozen tree. It has not executed Rust locally or in Actions. The source is separate from the controller and remains unchanged.

The prospective job uses Ubuntu 24.04, Rust 1.100.0 and two Cargo build jobs. It builds the default native library test ELF, authenticates its actual Cargo artifact, retains the ELF and pinned Corsa 7.0.2 executable bytes, lists the real tests, then runs each of 16 exact names with one test thread. Every test must appear once and report one pass with no ignored tests. Corsa and Vue bytes/versions are pinned; `CORSA_PATH` and `VIZE_TEST_REQUIRE_TSGO=1` prohibit the native oracles from silently returning for an unavailable backend. Snapshot updates and force-pass environment overrides are disabled.

The 16 names preserve five new collection-demand controls, two complete generated-code/mapping snapshots, three full native VNode/constructor/shim diagnostic oracles, five existing native/fragment/dialect key contracts and the optional-property generation contract. Native tests use the existing exact assertions; no oracle, tolerance or snapshot is rewritten. The five new source controls are authored but unrun until this exact controller is reviewed and dispatched.

The receipt retains full process stdout/stderr, actual source and file images, backend identity, compiler artifact, test ELF bytes and all 16 named results. A failed process or missing/ignored/substitute test refuses the packet and leaves partial evidence. It makes no performance claim and does not replace the enforced reka-ui matrix, current full CI or later normal-CLI nonregression decision.
