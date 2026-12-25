//! The current CLI terminal envelope applied only to frozen expected stdout.
//! Original corpus bytes and every non-reference byte remain authoritative.
use vize_shared_lib::{String, cstr};

pub(crate) fn expected(historical: &str) -> String {
    historical.split_inclusive('\n').map(|line| {
        let Some(page) = line.strip_prefix("    Reference: docs/content/rules/") else {
            return String::from(line);
        };
        let page = page.strip_suffix('\n').unwrap_or(page);
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../docs/content/rules").join(page);
        assert!(path.is_file(), "frozen reference must name a committed page: {page}");
        let ending = if line.ends_with('\n') { "\n" } else { "" };
        cstr!("    Reference: https://github.com/ubugeeei-prod/vize/blob/main/docs/content/rules/{page}{ending}")
    }).collect()
}

#[test]
fn only_terminal_reference_lines_gain_the_public_repository_prefix() {
    let historical = "Reference: docs/content/rules/cross-file.md\n    Reference: docs/content/rules/cross-file.md\n    Help: docs/content/rules/cross-file.md\n    Reference: https://example.test/rule\n    Reference: docs/content/rules/reference/vue-no-v-html.md";
    assert_eq!(
        expected(historical),
        "Reference: docs/content/rules/cross-file.md\n    Reference: https://github.com/ubugeeei-prod/vize/blob/main/docs/content/rules/cross-file.md\n    Help: docs/content/rules/cross-file.md\n    Reference: https://example.test/rule\n    Reference: https://github.com/ubugeeei-prod/vize/blob/main/docs/content/rules/reference/vue-no-v-html.md"
    );
}
