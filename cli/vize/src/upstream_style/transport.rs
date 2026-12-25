use super::{
    Evaluation, EvaluationOptions, ProcessEvidence, TransportFailure, TransportIssue,
    output::WireOutcome, process,
};
use serde::{Deserialize, Serialize};
use std::{
    ffi::OsStr,
    path::{Component, Path, PathBuf},
};
use vize_ir_l1_to_l2::style::preprocess_inputs::OriginalPreprocessorInput;
use vize_shared_lib::{String, ToCompactString};

#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Request {
    file: String,
    lang: String,
    source: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Response {
    schema: String,
    request: Request,
    outcome: WireOutcome,
}

fn failure(
    issue: TransportIssue,
    message: impl std::fmt::Display,
    process: ProcessEvidence,
) -> Evaluation {
    Evaluation {
        process,
        outcome: Err(TransportFailure {
            issue,
            message: message.to_compact_string(),
        }),
    }
}

fn no_process(issue: TransportIssue, message: impl std::fmt::Display) -> Evaluation {
    failure(issue, message, process::empty())
}

fn original_file(file: &Path) -> std::io::Result<PathBuf> {
    let absolute = std::path::absolute(file)?;
    if file.components().any(|part| part == Component::ParentDir) {
        // Node resolves '..' lexically. Resolve the real filesystem parent
        // first, so a symlink followed by '..' cannot select another project.
        // The filename itself may be virtual and need not exist on disk.
        let parent = absolute.parent().ok_or_else(|| {
            std::io::Error::other("original file does not have a parent directory")
        })?;
        let name = absolute
            .file_name()
            .ok_or_else(|| std::io::Error::other("original file does not have a filename"))?;
        return Ok(parent.canonicalize()?.join(name));
    }
    Ok(absolute)
}

pub(super) fn evaluate(
    node: &OsStr,
    file: &Path,
    input: &OriginalPreprocessorInput<'_, '_>,
    options: &EvaluationOptions,
) -> Evaluation {
    let file = match original_file(file) {
        Ok(file) => file,
        Err(error) => return no_process(TransportIssue::File, error),
    };
    let Some(file) = file.to_str() else {
        return no_process(TransportIssue::File, "upstream file path is not UTF-8");
    };
    let request = Request {
        file: file.into(),
        lang: input.upstream_language().into(),
        source: input.source().into(),
    };
    let bytes = match serde_json::to_vec(&request) {
        Ok(bytes) => bytes,
        Err(error) => return no_process(TransportIssue::Request, error),
    };
    let (process, process_failure) = process::run(node, &bytes, options);
    if let Some(failure) = process_failure {
        return Evaluation {
            process,
            outcome: Err(failure),
        };
    }
    if !process.status.is_some_and(|status| status.success()) {
        return failure(
            TransportIssue::Exit,
            "upstream Node entry exited unsuccessfully; inspect raw evidence",
            process,
        );
    }
    // Actual raw bytes and status exist before either text/JSON decoding step.
    let text = match core::str::from_utf8(&process.response) {
        Ok(text) => text,
        Err(error) => return failure(TransportIssue::Utf8, error, process),
    };
    let response: Response = match serde_json::from_str(text) {
        Ok(response) => response,
        Err(error) => return failure(TransportIssue::Protocol, error, process),
    };
    if response.schema != "vize-original-upstream-style-v1" || response.request != request {
        return failure(
            TransportIssue::Protocol,
            "upstream response does not match the whole dispatched request",
            process,
        );
    }
    Evaluation {
        process,
        outcome: Ok(response.outcome.into()),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::original_file;

    #[test]
    fn symlink_parent_traversal_selects_the_filesystem_project_with_a_virtual_leaf() {
        let root = tempfile::tempdir().unwrap();
        let project = root.path().join("real");
        std::fs::create_dir_all(project.join("child")).unwrap();
        std::fs::create_dir(root.path().join("lexical")).unwrap();
        std::os::unix::fs::symlink(project.join("child"), root.path().join("lexical/link"))
            .unwrap();
        let path = root.path().join("lexical/link/../virtual.vue");
        assert!(!project.join("virtual.vue").exists());
        assert_eq!(
            original_file(&path).unwrap(),
            project.canonicalize().unwrap().join("virtual.vue")
        );
        let ordinary = root.path().join("lexical/virtual.vue");
        assert_eq!(original_file(&ordinary).unwrap(), ordinary);
    }
}
