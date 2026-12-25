//! The Corsa fallback ladder: how a degradation from a faster/stronger check
//! path to a slower/weaker one is classified and signalled.

use vize_carton::{String, cstr};

use super::super::error::{CorsaError, CorsaResult};
use super::diagnostics::parse_diagnostic_code;
use crate::corsa_client::LspDiagnostic;

/// A degradation step on the Corsa fallback ladder. Each variant names the
/// faster/stronger path that failed and the slower/weaker path taken instead,
/// so an operator can tell from a single signal which capability was lost.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum FallbackStep {
    /// Parallel sharded CLI check failed; degraded to a single CLI program
    /// (doubles work on wide machines).
    ShardedCliToSingleCli,
    /// The CLI fast path failed; degraded to the much slower project-session
    /// API.
    CliToSession,
    /// The project-session API could not be spawned/handshaken; degraded back
    /// to a single CLI program.
    SessionToCli,
}

impl FallbackStep {
    /// This step's bit in [`FALLBACK_NOTICES_EMITTED`].
    const fn notice_bit(self) -> u8 {
        match self {
            FallbackStep::ShardedCliToSingleCli => 1,
            FallbackStep::CliToSession => 2,
            FallbackStep::SessionToCli => 4,
        }
    }

    pub(super) const fn description(self) -> &'static str {
        match self {
            FallbackStep::ShardedCliToSingleCli => {
                "sharded Corsa CLI check failed; degraded to a single CLI program"
            }
            FallbackStep::CliToSession => {
                "Corsa CLI fast path unavailable; degraded to the slower project-session API"
            }
            FallbackStep::SessionToCli => {
                "Corsa project-session API unavailable; degraded to a single CLI program"
            }
        }
    }
}

/// Coarse cause of a ladder degradation, so the signal distinguishes a dead
/// process from an unparseable runtime from a real type-check failure.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum FallbackCause {
    /// The Corsa process could not be spawned or died (IO error, broken pipe,
    /// closed reader, panic).
    Spawn,
    /// The Corsa process ran but its output could not be decoded/parsed.
    Parse,
    /// The Corsa process produced a usable error that is neither a spawn nor a
    /// parse problem.
    Check,
}

impl FallbackCause {
    pub(super) const fn label(self) -> &'static str {
        match self {
            FallbackCause::Spawn => "spawn",
            FallbackCause::Parse => "parse",
            FallbackCause::Check => "check",
        }
    }
}

/// Classify a ladder error as a spawn, parse, or check failure from its kind
/// and message, without depending on any single error variant.
pub(super) fn classify_fallback_cause(error: &CorsaError) -> FallbackCause {
    match error {
        CorsaError::Io(_) => FallbackCause::Spawn,
        CorsaError::JsonParse(_) => FallbackCause::Parse,
        _ => {
            let message = cstr!("{error}");
            if message.contains("Broken pipe")
                || message.contains("broken pipe")
                || message.contains("process is closed")
                || message.contains("jsonrpc reader")
                || message.contains("worker panicked")
                || message.contains("No such file")
                || message.contains("not found")
            {
                FallbackCause::Spawn
            } else if message.contains("marker")
                || message.contains("decode")
                || message.contains("parse")
                || message.contains("unexpected")
            {
                FallbackCause::Parse
            } else {
                FallbackCause::Check
            }
        }
    }
}

/// The ladder steps whose stderr notice this process has already printed, one
/// bit per [`FallbackStep`]. The structured `tracing` event fires on every
/// degradation (subscribers can dedup/aggregate), but each step's
/// human-facing line is printed at most once per process, so a large
/// project's repeated fallbacks stay quiet while a later, different step
/// (single CLI, then the session) is still announced.
pub(super) static FALLBACK_NOTICES_EMITTED: std::sync::atomic::AtomicU8 =
    std::sync::atomic::AtomicU8::new(0);

/// Serializes tests that exercise the process-global notice and environment
/// policy while the Rust test runner executes unrelated checks in parallel.
#[cfg(test)]
pub(super) static FALLBACK_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Emit an observable signal that the Corsa integration degraded to a
/// slower/weaker path. Always records a structured `tracing::warn!` event
/// (consumed by the LSP and CI which install a subscriber); additionally prints
/// a single human-readable stderr warning per process for the `vize check` CLI,
/// which installs no subscriber. The happy path never reaches this function, so
/// a fully fast-path run stays silent.
pub(super) fn warn_fallback(step: FallbackStep, error: &CorsaError) {
    let cause = classify_fallback_cause(error);
    tracing::warn!(
        target: "vize_typechecker::corsa::fallback",
        fallback = ?step,
        cause = cause.label(),
        error = %error,
        "{}",
        step.description(),
    );

    if let Some(notice) = fallback_stderr_notice(step, cause, &cstr!("{error}")) {
        eprintln!("{notice}");
    }
}

/// Build the human-facing stderr warning for a ladder degradation, claiming the
/// step's once-per-process slot as a side effect. Returns `None` when the
/// notice is suppressed (`VIZE_SILENCE_CORSA_FALLBACK`) or this step was
/// already announced this run, so a large project's repeated fallbacks stay
/// quiet. Separated from `eprintln!` so the once/suppression policy is
/// unit-testable without capturing real stderr.
pub(super) fn fallback_stderr_notice(
    step: FallbackStep,
    cause: FallbackCause,
    error: &str,
) -> Option<String> {
    // Noise-sensitive embedders can suppress only the stderr line; the
    // structured `tracing` event still fires for observability.
    if std::env::var_os("VIZE_SILENCE_CORSA_FALLBACK").is_some() {
        return None;
    }
    let bit = step.notice_bit();
    if FALLBACK_NOTICES_EMITTED.fetch_or(bit, std::sync::atomic::Ordering::Relaxed) & bit != 0 {
        return None;
    }
    Some(cstr!(
        "\x1b[33mwarning:\x1b[0m corsa: {} ({} failure: {}). Type checking continues on a slower path.",
        step.description(),
        cause.label(),
        fallback_reason(error),
    ))
}

/// The longest reason a fallback notice prints, in characters.
const FALLBACK_REASON_LIMIT: usize = 240;

/// The first line of the error that caused a fallback, bounded so a large
/// checker output cannot flood stderr. Without it the notice only named the
/// cause class, and a degraded run could not be diagnosed from its log.
pub(super) fn fallback_reason(error: &str) -> String {
    let line = error
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("no error message");
    let mut reason: String = line.chars().take(FALLBACK_REASON_LIMIT).collect();
    if line.chars().nth(FALLBACK_REASON_LIMIT).is_some() {
        reason.push_str("…");
    }
    reason
}

/// TypeScript's "Excessive complexity comparing types".
const EXCESSIVE_COMPLEXITY: u32 = 2859;

/// Refuse a session result that gave up comparing types.
///
/// A TypeScript checker caches every relation it computes and gives each new
/// comparison a budget of an eighth of what is left below 16 million cached
/// relations. A comparison that runs out reports TS2859, and the pair stays
/// cached as failed for the rest of the walk. The native CLI spreads the files
/// over its `--checkers` checkers, each with its own cache; the project
/// session answers every file from one checker. On a large project that one
/// cache fills, later comparisons fail with TS2859, false errors appear beside
/// them and real ones vanish. Such a result says how the files were spread
/// over checkers, not what the code is, so it is never reported: a caller that
/// can re-check through the CLI does, the others fail the run.
///
/// It reads the session's own reply, before mapping: an overflow in generated
/// code that maps to no authored position still poisons the files after it.
pub(super) fn refuse_exhausted_session(
    raw_diagnostics: &[(String, Vec<LspDiagnostic>)],
) -> CorsaResult<()> {
    let exhausted = raw_diagnostics
        .iter()
        .flat_map(|(_, diagnostics)| diagnostics)
        .filter(|diagnostic| {
            parse_diagnostic_code(diagnostic.code.as_ref()) == Some(EXCESSIVE_COMPLEXITY)
        })
        .count();
    if exhausted == 0 {
        return Ok(());
    }
    Err(CorsaError::CorsaExecution {
        exit_code: 1,
        message: cstr!(
            "the project session gave up comparing types ({exhausted} TS2859 diagnostics), so its result is incomplete and was discarded"
        ),
    })
}
