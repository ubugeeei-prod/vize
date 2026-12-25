#[cfg(unix)]
use super::TransportIssue;
use super::{EvaluationOptions, evaluate};
#[cfg(unix)]
use std::ffi::OsStr;
use vize_ir_l1::{
    container::vue::{DescriptorOptions, Vue},
    markup::SurfaceParseOptions,
};
use vize_ir_l1_to_l2::style::preprocess_inputs::{
    OriginalPreprocessorInput, PreprocessorResultIssue,
};
use vize_shared_lib::{
    Allocator, String,
    config::{VueDialect, VueVersion},
};

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

fn process_options() -> EvaluationOptions {
    EvaluationOptions {
        work_timeout: std::time::Duration::from_secs(1),
        max_evidence_bytes_per_stream: 1024 * 1024,
    }
}

#[cfg(unix)]
#[test]
fn transport_start_failure_keeps_original_request_custody_without_provider_credit() {
    let source =
        "<template><div /></template><style lang='scss'>$gap: 2px; .a {width:$gap}</style>";
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(&arena, source, options());
    let input =
        OriginalPreprocessorInput::from_style(owner.admitted().unwrap().styles().next().unwrap())
            .unwrap()
            .unwrap();
    let directory = tempfile::tempdir().unwrap();
    let node = directory.path().join("missing-node-executable");
    let result = evaluate(
        node.as_os_str(),
        &directory.path().join("source.vue"),
        &input,
        &process_options(),
    );
    let evaluation = result.for_input(&input).unwrap();
    assert!(evaluation.process().status().is_none());
    assert!(evaluation.process().stdout().is_empty());
    assert!(evaluation.process().stderr().is_empty());
    let failure = evaluation.outcome().err().unwrap();
    assert_eq!(failure.issue(), TransportIssue::Start);
    assert!(!failure.message().is_empty());
    assert_eq!(
        result
            .into_unchecked_evaluation()
            .outcome()
            .err()
            .unwrap()
            .issue(),
        TransportIssue::Start
    );
}

#[test]
fn actual_attempt_authority_rejects_identical_siblings_foreign_and_stale_versions() {
    let source = String::from(
        "<template><div /></template><style lang='less'>@gap: 2px;</style><style lang='less'>@gap: 2px;</style>",
    );
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(&arena, &source, options());
    let mut styles = owner.admitted().unwrap().styles();
    let first = OriginalPreprocessorInput::from_style(styles.next().unwrap())
        .unwrap()
        .unwrap();
    let sibling = OriginalPreprocessorInput::from_style(styles.next().unwrap())
        .unwrap()
        .unwrap();
    let directory = tempfile::tempdir().unwrap();
    let node = directory.path().join("missing-node-executable");
    let result = evaluate(
        node.as_os_str(),
        &directory.path().join("source.vue"),
        &first,
        &process_options(),
    );
    assert!(result.for_input(&first).is_ok());
    assert!(matches!(
        result.for_input(&sibling),
        Err(PreprocessorResultIssue::StyleSelection)
    ));
    for source in [source.clone(), source.replace("2px", "3px").into()] {
        let foreign_arena = Allocator::default();
        let foreign_owner = Vue.observe_descriptor(&foreign_arena, &source, options());
        let foreign = OriginalPreprocessorInput::from_style(
            foreign_owner.admitted().unwrap().styles().next().unwrap(),
        )
        .unwrap()
        .unwrap();
        assert!(matches!(
            result.for_input(&foreign),
            Err(PreprocessorResultIssue::SourceVersion)
        ));
    }
}

#[cfg(unix)]
#[test]
fn non_utf8_file_refuses_before_start_without_a_fabricated_process_status() {
    use std::os::unix::ffi::OsStringExt;
    let source = "<template><div /></template><style lang='sass'>$gap: 2px\n</style>";
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(&arena, source, options());
    let input =
        OriginalPreprocessorInput::from_style(owner.admitted().unwrap().styles().next().unwrap())
            .unwrap()
            .unwrap();
    let file = std::path::PathBuf::from(std::ffi::OsString::from_vec(vec![b'/', 255]));
    let result = evaluate(OsStr::new("node"), &file, &input, &process_options());
    let evaluation = result.for_input(&input).unwrap();
    assert_eq!(
        evaluation.outcome().err().unwrap().issue(),
        TransportIssue::File
    );
    assert!(evaluation.process().status().is_none());
}
