//! Checks of built-in rules that need more than one `<script setup>` program.
//!
//! The dispatcher asks a configured instance for one of these. A rule of the
//! same name that does not provide it keeps the ordinary dispatch.

use oxc_ast::ast::Program;

use super::{ScriptLintResult, ScriptRule, SfcScriptContext};

/// Ownership evidence for the normal script block, distinct from its absence.
#[derive(Clone, Copy)]
pub enum EmitsModuleScript<'a> {
    /// The SFC has no normal `<script>` block.
    Absent,
    /// A normal script exists but could not be parsed safely.
    Unavailable,
    /// The normal script was parsed and can provide macro-ownership evidence.
    Parsed {
        /// Parsed normal-script program.
        program: &'a Program<'a>,
        /// Byte offset of the script block within the SFC source.
        offset: usize,
    },
}

/// Normal-script evidence, borrowed from the existing SFC script pass.
#[derive(Clone, Copy)]
pub enum NoDupeKeysModuleScript<'a> {
    /// The SFC has no normal `<script>` block.
    Absent,
    /// A normal script exists but could not be parsed safely.
    Unavailable,
    /// The normal script was parsed and can provide collision evidence.
    Parsed {
        /// Parsed normal-script program.
        program: &'a Program<'a>,
        /// Byte offset of the script block within the SFC source.
        offset: usize,
    },
}

/// The setup check of `script/return-in-emits-validator`.
pub trait SetupEmitsValidator {
    /// Check the setup program beside the evidence of the normal script.
    fn check_setup_with_module<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        module: EmitsModuleScript<'a>,
        result: &mut ScriptLintResult,
    );
}

/// The runtime props check of `script/no-required-prop-with-default`.
pub trait SetupPropsDefaults {
    /// Check the runtime `defineProps` declaration of a setup program.
    fn check_setup_runtime(
        &self,
        program: &Program<'_>,
        offset: usize,
        result: &mut ScriptLintResult,
    );
}

/// The setup check of `script/no-deep-destructure-in-props`.
pub trait SetupPropsDestructure: ScriptRule {
    /// Check the `defineProps` binding of a setup program.
    fn check_setup(
        &self,
        program: &Program<'_>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    );
}

/// The setup check of `script/no-dupe-keys`.
pub trait SetupDupeKeys {
    /// Check the setup program beside the evidence of the normal script.
    fn check_setup_with_module<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        module: NoDupeKeysModuleScript<'a>,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    );
}
