//! Expected display for anonymous intersection members in component diagnostics.
use vize_shared_lib::String;

type Diagnostic = (String, Option<u32>, String);

pub(super) fn expected(mut rows: Vec<Diagnostic>, count: usize) -> Vec<Diagnostic> {
    adjust(rows.iter_mut().map(|(_, _, message)| message), count);
    rows
}

/// Only the stored expectation is adapted. The caller still compares the
/// entire observed vector, including the wording outside these exact tails.
pub(super) fn adjust<'a>(messages: impl Iterator<Item = &'a mut String>, count: usize) {
    let checker = super::resolve_test_tsgo_binary().expect("resolved component checker");
    let output = std::process::Command::new(checker)
        .arg("--version")
        .output()
        .unwrap();
    assert!(
        output.status.success() && output.stderr.is_empty(),
        "{output:?}"
    );
    let compact = std::str::from_utf8(&output.stdout).unwrap().trim() == "Version 7.1.2";
    let mut members = 0;
    for message in messages {
        members += message.matches(" & { ...; }").count();
        if compact {
            *message = message.replace(" & { ...; }", " & ...").into();
        }
    }
    assert_eq!(
        members, count,
        "anonymous intersection members in pinned messages"
    );
}
