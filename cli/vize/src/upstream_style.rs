//! Explicit upstream evaluation of one authentic original style request.
//!
//! This API does not replace preprocessing in `vize build`. It retains each
//! process's complete output and diagnostics with the original request version.
//! Provider maps describe the supplied block body, never the whole SFC. They
//! are not composed with scoped/module/binding output or admitted as native CSS.

use std::{ffi::OsStr, path::Path, process::ExitStatus, time::Duration};
use vize_ir_l1_to_l2::style::preprocess_inputs::{
    OriginalPreprocessorInput, PreprocessorResultIssue, UpstreamPreprocessorResult,
};

mod output;
mod process;
mod transport;
pub use output::{
    CompiledStyle, MapAssociation, MapIssue, MapSource, ProviderDiagnostic, ProviderIdentity,
    ProviderOutcome, UpstreamMap,
};

/// The actual direct-child result, retained before any decoding or assertion.
/// An unavailable status means no terminal process result was obtained.
pub struct ProcessEvidence {
    status: Option<ExitStatus>,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
    response: Vec<u8>,
    timed_out: bool,
    group_drained: bool,
    forced_cleanup: bool,
    raw_complete: bool,
    stdout_bytes: u64,
    stderr_bytes: u64,
    response_bytes: u64,
}

impl ProcessEvidence {
    pub fn status(&self) -> Option<ExitStatus> {
        self.status
    }

    pub fn stdout(&self) -> &[u8] {
        &self.stdout
    }

    /// Captured provider warnings/debug output, including imported-source messages.
    /// `raw_complete()` distinguishes full captures from failed partial snapshots.
    /// These bytes belong to this request; no source span is fabricated for them.
    pub fn stderr(&self) -> &[u8] {
        &self.stderr
    }
    /// The private wire response is separate from provider stdout and stderr.
    pub fn response(&self) -> &[u8] {
        &self.response
    }
    pub fn timed_out(&self) -> bool {
        self.timed_out
    }
    /// Observed closure of the selected POSIX process group, not all descendants.
    pub fn group_drained(&self) -> bool {
        self.group_drained
    }
    pub fn forced_cleanup(&self) -> bool {
        self.forced_cleanup
    }
    /// All three snapshots are complete only after a natural selected-group drain.
    pub fn raw_complete(&self) -> bool {
        self.raw_complete
    }
    pub fn stdout_bytes(&self) -> u64 {
        self.stdout_bytes
    }
    pub fn stderr_bytes(&self) -> u64 {
        self.stderr_bytes
    }
    pub fn response_bytes(&self) -> u64 {
        self.response_bytes
    }
}

/// Required finite work and capture bounds; there is no implicit runtime budget.
pub struct EvaluationOptions {
    pub work_timeout: Duration,
    /// Maximum bytes retained per stream. Observed live growth above this bound
    /// also refuses and cleans up the selected process group. Polling can
    /// overshoot between observations; this is not a filesystem quota.
    pub max_evidence_bytes_per_stream: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportIssue {
    File,
    Request,
    Start,
    Wait,
    Exit,
    Utf8,
    Protocol,
    Options,
    ProcessGroup,
    Deadline,
    Capture,
    OutputLimit,
}

/// Failure retains any raw process evidence collected before it occurred.
pub struct TransportFailure {
    issue: TransportIssue,
    message: vize_shared_lib::String,
}

impl TransportFailure {
    pub fn issue(&self) -> TransportIssue {
        self.issue
    }

    pub fn message(&self) -> &str {
        &self.message
    }
}

/// One completed attempt. A provider failure is distinct from transport failure.
pub struct Evaluation {
    process: ProcessEvidence,
    outcome: Result<ProviderOutcome, TransportFailure>,
}

impl Evaluation {
    pub fn process(&self) -> &ProcessEvidence {
        &self.process
    }

    pub fn outcome(&self) -> Result<&ProviderOutcome, &TransportFailure> {
        self.outcome.as_ref()
    }
}

/// Private source authority is minted only by the actual evaluation entry below.
/// A public raw outcome cannot be promoted into an evaluated version:
/// ```compile_fail
/// use vize::upstream_style::EvaluatedStyle;
/// fn forge() { let result = EvaluatedStyle { result: todo!() }; }
/// ```
/// Nor can raw process bytes construct an evaluated response:
/// ```compile_fail
/// use vize::upstream_style::Evaluation;
/// fn forge() { let result = Evaluation { process: todo!(), outcome: todo!() }; }
/// ```
pub struct EvaluatedStyle<'a> {
    result: UpstreamPreprocessorResult<'a, Evaluation>,
}

impl EvaluatedStyle<'_> {
    /// Applying an outcome requires the same original source and selected style.
    pub fn for_input(
        &self,
        input: &OriginalPreprocessorInput<'_, '_>,
    ) -> Result<&Evaluation, PreprocessorResultIssue> {
        self.result.for_input(input)
    }

    /// Raw conversion drops the original-version authority.
    pub fn into_unchecked_evaluation(self) -> Evaluation {
        self.result.into_unchecked_result()
    }
}

/// Evaluate the whole original body with the project's own installed package.
///
/// The supplied Node executable must support native TypeScript module input
/// (Node 24.2+). This opt-in API starts one process per request: that keeps raw
/// diagnostics attributable without intercepting provider loggers. Map creation,
/// serialization, source association and output retention add unmeasured work
/// and allocations. Existing build defaults and package-resolution order remain.
/// A selected POSIX process group must close naturally before response decoding;
/// forced cleanup never qualifies an outcome. Other platforms currently return
/// a typed refusal before execution. This additive API is not a default switch.
/// Public consumers borrow CSS only after checking its original request:
/// ```
/// use vize::upstream_style::{EvaluatedStyle, ProviderOutcome};
/// use vize_ir_l1_to_l2::style::preprocess_inputs::OriginalPreprocessorInput;
/// fn borrowed_css<'r>(
///     result: &'r EvaluatedStyle<'_>,
///     current: &OriginalPreprocessorInput<'_, '_>,
/// ) -> Option<&'r str> {
///     match result.for_input(current).ok()?.outcome().ok()? {
///         ProviderOutcome::Compiled { output, .. } => Some(output.css()),
///         _ => None,
///     }
/// }
/// let _reader = borrowed_css;
/// ```
/// A bounded refusal still belongs to the exact original request and needs no
/// installed provider. A zero budget refuses before starting a process:
/// ```
/// use std::{ffi::OsStr, path::Path, time::Duration};
/// use vize::{carton::{Allocator, config::{VueDialect, VueVersion}},
///     upstream_style::{EvaluationOptions, evaluate}};
/// use vize_ir_l1::{container::vue::{DescriptorOptions, Vue}, markup::SurfaceParseOptions};
/// use vize_ir_l1_to_l2::style::preprocess_inputs::OriginalPreprocessorInput;
/// let source = "<template><div /></template><style lang='scss'>$gap: 2px;</style>";
/// let arena = Allocator::default();
/// let owner = Vue.observe_descriptor(&arena, source, DescriptorOptions {
///     version: VueVersion::V3, dialect: VueDialect::Vue,
///     template: SurfaceParseOptions::default(),
/// });
/// let input = OriginalPreprocessorInput::from_style(
///     owner.admitted().unwrap().styles().next().unwrap(),
/// ).unwrap().unwrap();
/// assert_eq!(input.source(), "$gap: 2px;");
/// let result = evaluate(OsStr::new("node"), Path::new("example.vue"), &input,
///     &EvaluationOptions { work_timeout: Duration::ZERO, max_evidence_bytes_per_stream: 1024 });
/// let response = result.for_input(&input).unwrap();
/// assert!(response.outcome().is_err());
/// assert!(response.process().status().is_none());
/// assert!(response.process().stdout().is_empty());
/// assert!(response.process().stderr().is_empty());
/// assert!(response.process().response().is_empty());
/// ```
pub fn evaluate<'a>(
    node: &OsStr,
    file: &Path,
    input: &OriginalPreprocessorInput<'_, 'a>,
    options: &EvaluationOptions,
) -> EvaluatedStyle<'a> {
    let evaluation = transport::evaluate(node, file, input, options);
    EvaluatedStyle {
        result: input.associate_result(evaluation),
    }
}

#[cfg(test)]
mod tests;
