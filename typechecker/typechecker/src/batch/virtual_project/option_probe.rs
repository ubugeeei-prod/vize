//! A second, input-less `tsconfig` whose only job is to make the checker report
//! the user's `compilerOptions` diagnostics (#3448).
//!
//! [`super::tsconfig_gen`] deliberately writes a *sanitized* config: the
//! path-sensitive options are stripped so they cannot resolve against the mirror,
//! and the options the native checker removed are rewritten to their nearest
//! working equivalent (`target: ES5` becomes `ES2015`, legacy `moduleResolution`
//! becomes `bundler`). Every one of those edits also erases the diagnostic the
//! option would have produced, so `vize check` silently accepted a config that
//! `tsc` and `vue-tsc` reject:
//!
//! ```text
//! vue-tsc  tsconfig.json(15,5): error TS5101: Option 'baseUrl' is deprecated ...
//! vize     (nothing)
//! ```
//!
//! Options the sanitizer leaves alone were never affected — an unknown option
//! still reaches the checker inside the generated config and is already
//! reported — so the gap is exactly the sanitizer's own edits, and
//! [`option_probe_is_needed`] tests for exactly those.
//!
//! The probe config carries the *unsanitized* options with no inputs at all
//! (`"files": []`, `"include": []`). Config options are validated before any
//! program is built, so the checker still reports every one of them; measured
//! with `tsgo` at ~45 ms against ~200 ms for the same options with a single
//! source file. Nothing is resolved, so the unrebased path options are inert.

use std::path::PathBuf;

use serde_json::{Map, Value};
use vize_carton::profile;

use crate::batch::error::CorsaResult;
use crate::batch::materialize_fs::write_if_changed;

use super::VirtualProject;
use super::tsconfig_paths::parse_jsonc_value;

/// Name of the probe config inside the virtual root. Like the shard configs it
/// is written after materialization and pruned by the next run, so it is not
/// part of the expected materialized file set.
const OPTION_PROBE_CONFIG: &str = "tsconfig.options.json";

impl VirtualProject {
    /// Write the option probe config, or `None` when the generated config
    /// already carries every option the user declared and the main run
    /// therefore reports their diagnostics on its own.
    ///
    /// Returns the narrowing that reading the probe's output must apply, derived
    /// from the same declared options, so the caller does not re-read the config.
    pub(crate) fn write_option_probe_tsconfig(
        &self,
    ) -> CorsaResult<Option<(PathBuf, OptionDiagnosticNarrowing)>> {
        let Some(tsconfig_path) = self.resolved_tsconfig_path() else {
            return Ok(None);
        };
        let mut declared = self.load_compiler_options_verbatim(Some(tsconfig_path.as_path()))?;
        if declared.is_empty() || !option_probe_is_needed(&declared, &self.generated_options()) {
            return Ok(None);
        }

        let major = installed_typescript_major(&self.project_root);
        let narrowing = OptionDiagnosticNarrowing::from_declared(
            &declared,
            major.is_some_and(|major| major >= 6),
        );
        normalize_import_emit_mode(&mut declared, || major);
        let path = self.virtual_root.join(OPTION_PROBE_CONFIG);
        let content = serde_json::to_string_pretty(&option_probe_value(declared))?;
        profile!(
            "canon.project.write_option_probe",
            write_if_changed(&path, content.as_bytes())
        )?;
        Ok(Some((path, narrowing)))
    }

    /// `compilerOptions` of the config `tsconfig_gen` wrote for this run. Read
    /// back from disk rather than recomputed so the comparison can never drift
    /// from what the checker actually sees.
    #[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
    fn generated_options(&self) -> Map<std::string::String, Value> {
        let path = self.generated_tsconfig_path();
        std::fs::read_to_string(path)
            .ok()
            .and_then(|content| parse_jsonc_value(&content).ok())
            .and_then(|config| {
                config
                    .get("compilerOptions")
                    .and_then(Value::as_object)
                    .cloned()
            })
            .unwrap_or_default()
    }
}

/// Which of the probe's option diagnostics the user's own `vue-tsc` toolchain
/// would also report.
///
/// vize's checker is the native TypeScript 7 runtime, which
/// *removed* options that TypeScript 6 merely deprecates and TypeScript 5.x
/// accepts silently. Its `TS5102`/`TS5108` "has been removed" family therefore
/// names exactly the 6.0-era deprecations — measured against `tsc` 6.0.3 and
/// 5.8.3, every option the family fires on (`baseUrl`, `downlevelIteration`,
/// `target=ES5`, `moduleResolution=node10`) errors under 6 as
/// `TS5101`/`TS5107` and is silent under 5.x, while 5.0-era removals surface
/// from the native checker as `TS5023`/`TS6046` instead and stay forwarded.
/// So the family is forwarded when the project's installed `typescript` is 6+
/// (same verdict, different code) and dropped below that (or when no
/// `typescript` is resolvable), where forwarding would report an error on a
/// config the user's `vue-tsc` accepts today — a false positive against the
/// very tool this measures (#3448, #3886).
///
/// This is the deliberate answer to "whose verdict does a vize option diagnostic
/// represent": the user's `vue-tsc` toolchain, not vize's own checker. The cost
/// is that vize cannot warn about what its checker has removed; the alternative
/// costs `vize check` the ability to pass configs that work today.
#[derive(Clone, Copy, Default)]
pub(crate) struct OptionDiagnosticNarrowing {
    /// The user declared `baseUrl`. TypeScript 6 resolves a non-relative `paths`
    /// target against it; TypeScript 7 removed `baseUrl`, so the same target is
    /// `TS5090: Non-relative paths are not allowed`. `baseUrl` plus non-relative
    /// `paths` is the single most common `paths` spelling in Vue projects, so
    /// forwarding that would fire across the ecosystem.
    declares_base_url: bool,
    /// The user set `ignoreDeprecations`, which silences TypeScript 6's
    /// deprecation errors. TypeScript 7 has nothing to silence — the options are
    /// removed rather than deprecated — so it reports them regardless, and a
    /// project that did exactly what TypeScript told it to do would be clean
    /// under `vue-tsc` and an error under `vize` (#3505).
    ignores_deprecations: bool,
    /// The installed `typescript` is 6+, where the 6.0-era deprecations the
    /// removal family names are errors too. Below 6 they are silent, so the
    /// family is dropped wholesale (#3886).
    removals_in_baseline: bool,
}

/// `TS5090: Non-relative paths are not allowed. Did you forget a leading './'?`
const NON_RELATIVE_PATHS: u32 = 5090;

/// The deprecated/removed option family. TypeScript 6 spells them `TS5101`
/// (option) and `TS5107` (option value); TypeScript 7 spells the same two
/// `TS5102` and `TS5108` because it removed rather than deprecated them.
const DEPRECATION_CODES: [u32; 4] = [5101, 5102, 5107, 5108];

impl OptionDiagnosticNarrowing {
    #[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
    pub(crate) fn from_declared(
        declared: &Map<std::string::String, Value>,
        removals_in_baseline: bool,
    ) -> Self {
        Self {
            declares_base_url: declared.contains_key("baseUrl"),
            ignores_deprecations: declared.contains_key("ignoreDeprecations"),
            removals_in_baseline,
        }
    }

    /// Whether a probe diagnostic with this code is one `vue-tsc` would report.
    pub(crate) fn keeps(&self, code: u32) -> bool {
        if code == NON_RELATIVE_PATHS && self.declares_base_url {
            return false;
        }
        if DEPRECATION_CODES.contains(&code)
            && (self.ignores_deprecations || !self.removals_in_baseline)
        {
            return false;
        }
        true
    }
}

/// In TypeScript 4, preserve and remove only affect JavaScript output.
/// Neither has work to do in a no-emit check or declaration-only build.
/// Keep invalid values and the diagnostic-producing error mode visible.
#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
pub(super) fn normalize_import_emit_mode(
    options: &mut Map<std::string::String, Value>,
    installed_major: impl FnOnce() -> Option<u32>,
) {
    if matches!(
        options
            .get("importsNotUsedAsValues")
            .and_then(Value::as_str),
        Some("preserve" | "remove")
    ) && installed_major() == Some(4)
    {
        options.remove("importsNotUsedAsValues");
    }
}

/// Use the nearest installed TypeScript, as vue-tsc does. A missing
/// installation gives no evidence that a legacy option is supported.
pub(super) fn installed_typescript_major(project_root: &std::path::Path) -> Option<u32> {
    for dir in project_root.ancestors() {
        let manifest = dir.join("node_modules/typescript/package.json");
        let Ok(content) = std::fs::read_to_string(&manifest) else {
            continue;
        };
        return parse_jsonc_value(&content)
            .ok()
            .as_ref()
            .and_then(|package| package.get("version"))
            .and_then(Value::as_str)
            .and_then(|version| version.split('.').next()?.parse::<u32>().ok());
    }
    None
}

/// Whether the generated config lost or rewrote an option the user declared.
///
/// An option missing from the generated config can no longer produce its
/// diagnostic. So can one whose value was rewritten, but only when the value is
/// what the diagnostic is about — `TS5108: Option 'target=ES5' has been removed`
/// names it, while the re-anchored `paths` map and `typeRoots` list keep their
/// key and with it every diagnostic their presence triggers. Comparing only
/// string-valued options draws exactly that line.
#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
fn option_probe_is_needed(
    declared: &Map<std::string::String, Value>,
    generated: &Map<std::string::String, Value>,
) -> bool {
    declared
        .iter()
        .any(|(name, value)| match generated.get(name) {
            None => true,
            Some(written) => value.is_string() && written != value,
        })
}

/// The probe config: the declared options verbatim, with no inputs.
///
/// After normalizing legacy emit modes, empty `types` so a `@types` package that
/// resolves from the real tree alone cannot turn into a spurious `TS2688` here;
/// the generated config still carries the user's `types` and reports that case
/// itself. Nothing else is touched — an option added here could *invent* a
/// diagnostic the user's own config does not have. The executor supplies the
/// operation's `--noEmit` flag separately, matching the actual check invocation;
/// the authored emit options remain available for native option validation.
#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
fn option_probe_value(mut declared: Map<std::string::String, Value>) -> Value {
    declared.insert("types".into(), Value::Array(Vec::new()));

    let mut config = Map::new();
    config.insert("compilerOptions".into(), Value::Object(declared));
    config.insert("include".into(), Value::Array(Vec::new()));
    config.insert("files".into(), Value::Array(Vec::new()));
    Value::Object(config)
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::{option_probe_is_needed, option_probe_value};

    #[expect(clippy::disallowed_types, reason = "fixtures use std strings")]
    fn options(value: Value) -> serde_json::Map<std::string::String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn an_option_the_generated_config_dropped_needs_the_probe() {
        // `baseUrl` is stripped by `tsconfig_gen`, which also erases its
        // `TS5101`/`TS5102`.
        assert!(option_probe_is_needed(
            &options(json!({ "strict": true, "baseUrl": "." })),
            &options(json!({ "strict": true })),
        ));
    }

    #[test]
    fn a_rewritten_string_option_needs_the_probe() {
        // `normalize_native_removed_options` turns `ES5` into `ES2015`, and the
        // diagnostic names the value: `TS5108: Option 'target=ES5' has been removed`.
        assert!(option_probe_is_needed(
            &options(json!({ "target": "ES5" })),
            &options(json!({ "target": "ES2015" })),
        ));
    }

    #[test]
    fn a_re_anchored_paths_map_does_not_need_the_probe() {
        // `paths` and `typeRoots` keep their key, so every diagnostic their presence
        // triggers still fires in the main run; only their targets are re-anchored.
        assert!(!option_probe_is_needed(
            &options(json!({
                "paths": { "@/*": ["./src/*"] },
                "typeRoots": ["./types"],
            })),
            &options(json!({
                "paths": { "@/*": ["./src/*", "../../../src/*"] },
                "typeRoots": ["./types", "../../../types"],
            })),
        ));
    }

    #[test]
    fn options_carried_through_unchanged_do_not_need_the_probe() {
        assert!(!option_probe_is_needed(
            &options(json!({ "strict": true, "target": "ES2022" })),
            &options(json!({
                "strict": true,
                "target": "ES2022",
                "allowImportingTsExtensions": true,
                "noEmit": true,
            })),
        ));
    }

    #[test]
    fn the_probe_config_keeps_the_declared_options_and_takes_no_inputs() {
        let config = option_probe_value(options(json!({
            "baseUrl": ".",
            "strict": true,
            "types": ["node"],
        })));

        assert_eq!(
            config,
            json!({
                "compilerOptions": {
                    "baseUrl": ".",
                    "strict": true,
                    // The only override: an unresolvable `@types` package must not
                    // turn into a spurious TS2688 in a program that resolves nothing.
                    "types": [],
                },
                "include": [],
                "files": [],
            })
        );
    }
}
