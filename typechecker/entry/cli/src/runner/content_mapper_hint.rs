//! Recommends the Content Mapper to projects whose TypeScript can load it.
//!
//! TypeScript 7.1 checks `.vue` files itself through a content mapper, so a
//! project that has it can run `tsc` for everything. `vize check` stays
//! supported: this is a recommendation on stderr, never a diagnostic.

use std::path::Path;

use serde_json::Value;
use vize_shared_lib::{String, cstr};
use vize_typechecker_input::tsconfig_inputs::{
    parse_jsonc_value, read_extends_entries, resolve_extended_tsconfig,
};

use super::{ProgramExecution, text_style::TextStyle};
use crate::CheckArgs;

/// The first TypeScript release that loads content mappers.
const FIRST_SUPPORTED: (u32, u32) = (7, 1);

/// Print the recommendation once, for the first program it applies to.
pub(super) fn recommend(args: &CheckArgs, cwd: &Path, executions: &[ProgramExecution]) {
    if args.quiet || args.format == "json" {
        return;
    }
    let found = executions.iter().find_map(|execution| {
        let tsconfig = execution.tsconfig_path.as_deref()?;
        if !has_vue_file(execution) || declares_content_mapper(tsconfig, 0) {
            return None;
        }
        Some((tsconfig, installed_typescript(tsconfig.parent()?)?))
    });
    let Some((tsconfig, version)) = found.filter(|(_, version)| supports_mappers(version)) else {
        return;
    };
    let tsconfig = tsconfig.strip_prefix(cwd).unwrap_or(tsconfig).display();
    eprintln!(
        "\n{} TypeScript {version} can check .vue files itself with the Vize Content Mapper.",
        TextStyle::stderr().yellow("Recommended:"),
    );
    eprintln!("  Add \"contentMappers\" to {tsconfig}, then run:");
    eprintln!("    npx tsc --runExternalCode --noEmit -p {tsconfig}");
    eprintln!("  Setup: https://vizejs.dev/guide/content-mapper");
}

fn has_vue_file(execution: &ProgramExecution) -> bool {
    execution
        .input_files
        .iter()
        .any(|file| file.extension().is_some_and(|extension| extension == "vue"))
}

/// Whether the config, or one it extends, already lists a content mapper.
fn declares_content_mapper(tsconfig: &Path, depth: usize) -> bool {
    // An unreadable or cyclic chain gives no reason to recommend anything.
    if depth > 16 {
        return true;
    }
    let Some(value) = read_json(tsconfig) else {
        return true;
    };
    value.get("contentMappers").is_some()
        || read_extends_entries(&value).iter().any(|extends| {
            resolve_extended_tsconfig(tsconfig, extends)
                .is_some_and(|base| declares_content_mapper(&base, depth + 1))
        })
}

/// The version of the nearest installed TypeScript, as Node resolves it.
fn installed_typescript(directory: &Path) -> Option<String> {
    let manifest = directory
        .ancestors()
        .map(|parent| parent.join("node_modules/typescript/package.json"))
        .find(|manifest| manifest.is_file())?;
    let version = read_json(&manifest)?;
    Some(cstr!("{}", version.get("version")?.as_str()?))
}

fn supports_mappers(version: &str) -> bool {
    let mut parts = version.split(['.', '-']).map(str::parse::<u32>);
    match (parts.next(), parts.next()) {
        (Some(Ok(major)), Some(Ok(minor))) => (major, minor) >= FIRST_SUPPORTED,
        _ => false,
    }
}

fn read_json(path: &Path) -> Option<Value> {
    parse_jsonc_value(&std::fs::read_to_string(path).ok()?).ok()
}

#[cfg(test)]
mod tests {
    use super::supports_mappers;

    #[test]
    fn only_typescript_7_1_and_newer_load_content_mappers() {
        for version in ["7.1.0", "7.1.0-dev.20261101", "7.2.3", "8.0.0"] {
            assert!(supports_mappers(version), "{version}");
        }
        for version in ["5.9.3", "6.0.2", "7.0.4", "", "next"] {
            assert!(!supports_mappers(version), "{version}");
        }
    }
}
