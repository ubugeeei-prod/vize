//! What a native callback host reads from the linter that runs it.

use vize_i18n::Locale;
use vize_shared_lib::{FxHashMap, String, config::VueVersion};

use crate::diagnostic::{HelpLevel, Severity};

/// The reporting settings of one configured linter.
#[derive(Clone, Copy)]
pub struct NativeLintPolicy<'o> {
    /// Locale of the messages.
    pub locale: Locale,
    /// How much help a diagnostic carries.
    pub help_level: HelpLevel,
    /// The Vue version the host asked for.
    pub requested_vue_version: Option<VueVersion>,
    /// The Vapor mode the host asked for.
    pub requested_vapor_mode: Option<bool>,
    /// Severities the host configured by rule name.
    pub severity_overrides: &'o FxHashMap<String, Severity>,
    /// Identity of the linter, so that evidence never crosses registries.
    pub issuer: usize,
}
