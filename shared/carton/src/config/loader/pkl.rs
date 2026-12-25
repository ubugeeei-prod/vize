//! PKL config evaluation.
//!
//! PKL support prefers project-local binaries so workspaces get reproducible
//! evaluation without requiring a globally installed `pkl`. Process startup
//! failures are reported separately from module evaluation failures because only
//! the former should let config discovery fall through to lower-priority files.

use std::fmt;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::config::ConfigDocument;

#[derive(Debug)]
enum PklError {
    Process(std::io::Error),
    Eval(crate::String),
    Json(serde_json::Error),
}

impl fmt::Display for PklError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Process(error) => error.fmt(f),
            Self::Eval(error) => write!(f, "pkl eval failed: {error}"),
            Self::Json(error) => write!(f, "pkl eval produced invalid JSON: {error}"),
        }
    }
}

impl std::error::Error for PklError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Process(error) => Some(error),
            Self::Json(error) => Some(error),
            Self::Eval(_) => None,
        }
    }
}

/// Evaluate a PKL config and deserialize it into the raw config model.
pub(super) fn parse_pkl_config(path: &Path) -> Result<ConfigDocument, Box<dyn std::error::Error>> {
    let json = evaluate_pkl_config(path)?;
    super::parse::document_from_json(&json, path).map_err(|error| {
        match error.downcast::<serde_json::Error>() {
            Ok(error) => Box::new(PklError::Json(*error)) as Box<dyn std::error::Error>,
            Err(error) => error,
        }
    })
}

/// Evaluate a PKL config to JSON, trying project-local binaries first.
pub(super) fn evaluate_pkl_config(path: &Path) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let mut last_process_error = None;

    for command in pkl_command_candidates(path) {
        match evaluate_pkl_config_with_command(path, &command) {
            Ok(json) => return Ok(json),
            Err(error) if is_process_error(&error) => {
                last_process_error = Some(error);
            }
            Err(error) => return Err(Box::new(error)),
        }
    }

    Err(last_process_error
        .map(|error| Box::new(error) as Box<dyn std::error::Error>)
        .unwrap_or_else(|| {
            Box::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "failed to locate a usable pkl command",
            ))
        }))
}

/// Return true when a boxed parse error came from PKL process startup.
pub(super) fn is_process_error_box(error: &(dyn std::error::Error + 'static)) -> bool {
    error
        .downcast_ref::<PklError>()
        .is_some_and(is_process_error)
}

fn evaluate_pkl_config_with_command(path: &Path, command: &Path) -> Result<Vec<u8>, PklError> {
    let mut process = Command::new(command);
    process.arg("eval").arg("-f").arg("json").arg(path);
    if let Some(parent) = path.parent() {
        process.current_dir(parent);
    }
    let output = process.output().map_err(PklError::Process)?;
    if !output.status.success() {
        return Err(PklError::Eval(format_pkl_failure(&output)));
    }
    Ok(output.stdout)
}

fn is_process_error(error: &PklError) -> bool {
    matches!(error, PklError::Process(_))
}

fn format_pkl_failure(output: &std::process::Output) -> crate::String {
    let stderr = crate::cstr!("{}", String::from_utf8_lossy(&output.stderr).trim());
    if stderr.is_empty() {
        let stdout = crate::cstr!("{}", String::from_utf8_lossy(&output.stdout).trim());
        if stdout.is_empty() {
            output
                .status
                .code()
                .map(|code| crate::cstr!("exit code {code}"))
                .unwrap_or_else(|| "terminated by signal".into())
        } else {
            stdout
        }
    } else {
        stderr
    }
}

fn pkl_command_candidates(path: &Path) -> Vec<PathBuf> {
    let mut commands = Vec::with_capacity(9);

    push_pkl_command_candidates(&mut commands, path);

    if let Ok(current_dir) = std::env::current_dir() {
        push_pkl_command_candidates(&mut commands, &current_dir);
    }

    commands.push(PathBuf::from("pkl"));
    commands
}

fn push_pkl_command_candidates(commands: &mut Vec<PathBuf>, path: &Path) {
    let search_root = if path.is_dir() {
        path
    } else {
        path.parent().unwrap_or(path)
    };

    for ancestor in search_root.ancestors() {
        for binary in local_pkl_candidates(ancestor) {
            if binary.exists() && !commands.iter().any(|command| command == &binary) {
                commands.push(binary);
            }
        }
    }
}

/// Project-local pkl binaries under `base`, most direct first. The `.pnpm` and
/// `.bun` entries cover pkl installed transitively (through the `vize` CLI
/// package) by pnpm's and Bun's isolated linkers, whose hoist directories are
/// `node_modules/.pnpm/node_modules` and `node_modules/.bun/node_modules`.
fn local_pkl_candidates(base: &Path) -> [PathBuf; 10] {
    [
        base.join("node_modules/.bin/pkl"),
        base.join("node_modules/.bin/pkl.cmd"),
        base.join("node_modules/.pnpm/node_modules/.bin/pkl"),
        base.join("node_modules/.pnpm/node_modules/.bin/pkl.cmd"),
        base.join("node_modules/.bun/node_modules/.bin/pkl"),
        base.join("node_modules/.bun/node_modules/.bin/pkl.cmd"),
        base.join("node_modules/@pkl-community/pkl/pkl"),
        base.join("node_modules/@pkl-community/pkl/pkl.exe"),
        base.join("node_modules/.bun/node_modules/@pkl-community/pkl/pkl"),
        base.join("node_modules/.bun/node_modules/@pkl-community/pkl/pkl.exe"),
    ]
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::local_pkl_candidates;

    #[test]
    fn local_pkl_candidates_check_isolated_linker_hoists_after_direct_installs() {
        let base = Path::new("/workspace");
        let relative: Vec<PathBuf> = local_pkl_candidates(base)
            .iter()
            .map(|candidate| {
                candidate
                    .strip_prefix(base)
                    .expect("candidate should stay under base")
                    .to_path_buf()
            })
            .collect();
        let expected: Vec<PathBuf> = [
            "node_modules/.bin/pkl",
            "node_modules/.bin/pkl.cmd",
            "node_modules/.pnpm/node_modules/.bin/pkl",
            "node_modules/.pnpm/node_modules/.bin/pkl.cmd",
            "node_modules/.bun/node_modules/.bin/pkl",
            "node_modules/.bun/node_modules/.bin/pkl.cmd",
            "node_modules/@pkl-community/pkl/pkl",
            "node_modules/@pkl-community/pkl/pkl.exe",
            "node_modules/.bun/node_modules/@pkl-community/pkl/pkl",
            "node_modules/.bun/node_modules/@pkl-community/pkl/pkl.exe",
        ]
        .into_iter()
        .map(PathBuf::from)
        .collect();
        assert_eq!(relative, expected);
    }

    fn copy_pkl(source: &std::path::Path, target: &std::path::Path) {
        std::fs::create_dir_all(target).unwrap();
        for entry in std::fs::read_dir(source).unwrap() {
            let entry = entry.unwrap();
            if entry.file_type().unwrap().is_dir() {
                copy_pkl(&entry.path(), &target.join(entry.file_name()));
            } else {
                std::fs::copy(entry.path(), target.join(entry.file_name())).unwrap();
            }
        }
    }

    #[test]
    fn pkl_additional_directives_load_from_both_schema_entries() {
        for (schema, option_schema) in [
            ("VizeConfig.pkl", "LinterConfig.pkl"),
            ("vize.pkl", "vize.pkl"),
        ] {
            let dir = tempfile::tempdir().unwrap();
            copy_pkl(
                &std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../cli/npm/vize/pkl"),
                &dir.path().join("node_modules/vize/pkl"),
            );
            let path = dir.path().join("serialized-config.pkl");
            std::fs::write(
                &path,
                crate::cstr!(
                    r#"amends "node_modules/vize/pkl/{schema}"
import "node_modules/vize/pkl/{option_schema}" as Options
import "node_modules/vize/pkl/LintRuleOptionTypes.pkl" as Types
linter {{ ruleOptions = new Options.LintRuleOptions {{
  `vue/no-child-content` = new Types.NoChildContentOptions {{
    additionalDirectives = new Listing {{ "safe-html" }}
  }}
  `vue/require-toggle-inside-transition` = new Types.RequireToggleInsideTransitionOptions {{
    additionalDirectives = new Listing {{ "dialog" }}
  }}
}} }}
"#
                )
                .as_str(),
            )
            .unwrap();
            let document = super::parse_pkl_config(&path).unwrap();
            let options = document.lint_rule_options();
            let rules = options.template_rules();
            assert_eq!(
                rules
                    .no_child_content
                    .as_ref()
                    .unwrap()
                    .additional_directives,
                ["safe-html"]
            );
            assert_eq!(
                rules
                    .require_toggle_inside_transition
                    .as_ref()
                    .unwrap()
                    .additional_directives,
                ["dialog"]
            );
        }
    }

    #[test]
    fn pkl_static_attribute_options_load_from_both_schema_entries() {
        for schema in ["VizeConfig.pkl", "vize.pkl"] {
            let option_schema = if schema == "VizeConfig.pkl" {
                "LinterConfig.pkl"
            } else {
                "vize.pkl"
            };
            let dir = tempfile::tempdir().unwrap();
            copy_pkl(
                &std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../cli/npm/vize/pkl"),
                &dir.path().join("node_modules/vize/pkl"),
            );
            let path = dir.path().join("serialized-config.pkl");
            std::fs::write(
                &path,
                crate::cstr!(
                    r#"amends "node_modules/vize/pkl/{schema}"
import "node_modules/vize/pkl/{option_schema}" as Options
import "node_modules/vize/pkl/LintRuleOptionTypes.pkl" as Types
linter {{ ruleOptions = new Options.LintRuleOptions {{ `vue/no-restricted-static-attribute` = new Listing {{
  new Types.RestrictedStaticAttributeSpec {{ key = "disabled"; value = true; message = "" }}
}} }} }}
"#
                )
                .as_str(),
            )
            .unwrap();
            let document = super::parse_pkl_config(&path).unwrap();
            let options = document.lint_rule_options();
            let configured = options.configured_vue();
            assert_eq!(
                serde_json::to_value(configured.no_restricted_static_attribute.as_ref().unwrap())
                    .unwrap(),
                serde_json::json!([{"key":"disabled","value":true,"message":""}])
            );
            let invalid = std::fs::read_to_string(&path)
                .unwrap()
                .replace("value = true", "value = false");
            std::fs::write(&path, invalid).unwrap();
            assert!(super::parse_pkl_config(&path).is_err());
        }
    }
}
