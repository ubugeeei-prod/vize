#![expect(clippy::unwrap_used, reason = "exact authored projection laws")]

use super::{InvalidReferencePath, emit, validate_reference_paths};
use vize_carton::String;

#[test]
fn complete_directives_preserve_literal_target_names_and_deduplicate() {
    let paths = [
        "",
        "/tmp/雪&<>/types.d.ts",
        "/tmp/雪&<>/types.d.ts",
        "/tmp/it's/types.d.ts",
        "/tmp/a\"b/types.d.ts",
        "./relative&types.d.ts",
    ]
    .map(String::from);
    let mut code = crate::virtual_ts::TextBuf::default();
    emit(&mut code, &paths);
    assert_eq!(
        code,
        concat!(
            "/// <reference path=\"/tmp/雪&<>/types.d.ts\" />\n",
            "/// <reference path=\"/tmp/it's/types.d.ts\" />\n",
            "/// <reference path='/tmp/a\"b/types.d.ts' />\n",
            "/// <reference path=\"./relative&types.d.ts\" />\n",
        )
    );
    assert_eq!(validate_reference_paths(&paths), Ok(()));
}

#[test]
fn unrepresentable_paths_report_the_exact_value_and_reason() {
    for (path, reason) in [
        (
            "a\nb.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "a\rb.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "a\0b.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "a\u{2028}b.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "a\u{2029}b.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "a'\"b.d.ts",
            "a TypeScript reference path cannot contain both quote delimiters",
        ),
    ] {
        let paths = [String::from(path)];
        assert_eq!(
            validate_reference_paths(&paths),
            Err(InvalidReferencePath { path, reason })
        );
        let mut code = crate::virtual_ts::TextBuf::default();
        emit(&mut code, &paths);
        assert_eq!(code, "");
    }
}
