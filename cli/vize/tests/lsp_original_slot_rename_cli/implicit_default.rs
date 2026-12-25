//! The implicit name has diagnostic ownership without a builtin tag identity.

use crate::support::lsp_vue_project::Fixture;
use serde_json::{Value, json};

fn diagnostic(code: u32, message: &str, start: u32, end: u32) -> Value {
    json!([{
        "code": code,
        "message": message,
        "range": {
            "start": {"line": 3, "character": start},
            "end": {"line": 3, "character": end}
        },
        "severity": 1,
        "source": "vize/types"
    }])
}

#[test]
fn implicit_outlet_diagnostics_preserve_builtin_tag_navigation() {
    let missing_default = diagnostic(
        2339,
        "Property 'default' does not exist on type '{ header: unknown; }'.",
        11,
        15,
    );
    let cases = [
        (
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitDefault.vue.txt"
            )),
            json!([]),
        ),
        (
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitDefaultPayload.vue.txt"
            )),
            json!([]),
        ),
        (
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitHeaderOnly.vue.txt"
            )),
            missing_default.clone(),
        ),
        (
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitHeaderOnlyPayload.vue.txt"
            )),
            missing_default,
        ),
        (
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitDefaultPayloadInvalid.vue.txt"
            )),
            diagnostic(
                2322,
                "Type 'string' is not assignable to type 'number'.",
                16,
                21,
            ),
        ),
    ];
    for (source, expected) in cases {
        for newline in ["\n", "\r\n"] {
            let source = source.replace('\n', newline);
            let mut fixture = Fixture::new_with_vue(&source);
            assert_eq!(fixture.open(&source), expected);
            assert_eq!(
                fixture.request("textDocument/definition", &source, "lot "),
                json!(null)
            );
            assert_eq!(
                fixture.request_with(
                    "textDocument/references",
                    &source,
                    "lot ",
                    json!({"context":{"includeDeclaration":true}})
                ),
                json!([])
            );
            assert_eq!(
                fixture.request("textDocument/prepareRename", &source, "lot "),
                json!(null)
            );
            assert_eq!(
                fixture.request_with(
                    "textDocument/rename",
                    &source,
                    "lot ",
                    json!({"newName":"renamedTag"})
                ),
                json!(null)
            );
            fixture.shutdown();
        }
    }
}
