//! The product runtime before the Vue 4 mode, frozen with the custody procedure.

use super::digest;

const BEFORE: &str = include_str!(
    "../../../../../../../../tests/_fixtures/byte-custody/crates/vize_carton/src/config/loader/vite-runtime.before-vue-4.mjs.txt"
);

#[test]
fn before_vue_4_runtime_keeps_its_complete_source_and_native_assembly() {
    assert_eq!(
        digest(BEFORE.as_bytes()),
        "df4450d2f4d3383061051406915d0726bdbe7fe71cd0cec17016654125fa67d9"
    );
    assert_eq!(
        digest(super::super::assemble(BEFORE, false).unwrap().as_bytes()),
        "1031b4835ac8cf1e734221acb73ed958947f335f0f823057a62c3bf63093a59c"
    );
}
