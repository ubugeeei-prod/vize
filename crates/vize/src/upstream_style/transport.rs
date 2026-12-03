use super::{
    Evaluation, EvaluationOptions, ProcessEvidence, TransportFailure, TransportIssue,
    output::WireOutcome, process,
};
use serde::{Deserialize, Serialize};
use std::{ffi::OsStr, path::Path};
use vize_l0::{String, ToCompactString};
use vize_l1_to_l2::style::preprocess_inputs::OriginalPreprocessorInput;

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

pub(super) fn evaluate(
    node: &OsStr,
    file: &Path,
    input: &OriginalPreprocessorInput<'_, '_>,
    options: &EvaluationOptions,
) -> Evaluation {
    let file = match std::path::absolute(file) {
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
