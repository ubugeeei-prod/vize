//! Tailwind's design system, asked through the project's own Tailwind install.
//!
//! The answers come from a Node.js worker (see `worker.js`) that loads the
//! design system for a CSS entry with `@tailwindcss/node`, exactly as the
//! Tailwind integrations and prettier-plugin-tailwindcss do. Each file sends
//! its unseen classes in one batch; answers are cached per entry for the
//! process and dropped when the entry file changes. When Tailwind cannot be
//! loaded, the rules skip their checks and the first caller reports why.

use vize_shared_lib::{FxHashMap, String};

/// What Tailwind knows about one class.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Facts {
    /// Whether Tailwind generates CSS for the class.
    pub(super) known: bool,
    /// The contexts and properties the class sets; equal signatures override
    /// each other.
    pub(super) signature: Option<String>,
    /// Tailwind's canonical spelling, when asked for.
    pub(super) canonical: Option<String>,
}

/// The answer to one request.
pub(super) enum Reply<T> {
    Ready(T),
    /// Tailwind is not usable for this entry. `first` is set once per entry
    /// and process, for the caller that reports the notice.
    Unavailable {
        message: String,
        first: bool,
    },
}

#[cfg(not(target_arch = "wasm32"))]
mod engine;
#[cfg(all(test, not(target_arch = "wasm32")))]
pub(super) use engine::seed;
#[cfg(not(target_arch = "wasm32"))]
mod worker;

/// Facts for `classes` under the CSS entry at `entry`, with a one-time note
/// when canonical spellings are not available.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn ask(
    entry: &std::path::Path,
    classes: &[&str],
    canonical: bool,
) -> Reply<(FxHashMap<String, Facts>, Option<String>)> {
    engine::ask(entry, classes, canonical)
}

/// Each class list in Tailwind's order.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn sort(entry: &std::path::Path, lists: &[Vec<&str>]) -> Reply<Vec<Vec<String>>> {
    engine::sort(entry, lists)
}

/// The WebAssembly build has no Node.js to ask.
#[cfg(target_arch = "wasm32")]
pub(super) fn ask(
    _entry: &std::path::Path,
    _classes: &[&str],
    _canonical: bool,
) -> Reply<(FxHashMap<String, Facts>, Option<String>)> {
    unavailable()
}

/// The WebAssembly build has no Node.js to ask.
#[cfg(target_arch = "wasm32")]
pub(super) fn sort(_entry: &std::path::Path, _lists: &[Vec<&str>]) -> Reply<Vec<Vec<String>>> {
    unavailable()
}

#[cfg(target_arch = "wasm32")]
fn unavailable<T>() -> Reply<T> {
    Reply::Unavailable {
        message: "Tailwind's design system is not available in this build".into(),
        first: false,
    }
}

/// Report a notice once per process for a reason that has no entry.
pub(super) fn first_notice(reason: &str) -> bool {
    use std::sync::Mutex;
    static SEEN: Mutex<Vec<String>> = Mutex::new(Vec::new());
    let Ok(mut seen) = SEEN.lock() else {
        return false;
    };
    if seen.iter().any(|known| known == reason) {
        return false;
    }
    seen.push(reason.into());
    true
}
