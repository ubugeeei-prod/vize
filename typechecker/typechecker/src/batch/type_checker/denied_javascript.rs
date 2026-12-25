//! Without `allowJs`, an import of a JavaScript SFC belongs to the project's
//! own `*.vue` declaration, so the generated module is kept out of its reach.
//! With no such declaration TypeScript finds nothing at all and reports a
//! missing module, although the file exists. This restores what it reports for
//! an existing JavaScript module it may not read: `TS7016`, and nothing for a
//! side-effect import.

use crate::batch::{Diagnostic, VirtualProject};
use vize_carton::cstr;

const MISSING_MODULE: u32 = 2307;
const MISSING_SIDE_EFFECT_MODULE: u32 = 2882;
const UNTYPED_MODULE: u32 = 7016;

pub(super) fn apply(diagnostics: &mut Vec<Diagnostic>, project: &VirtualProject) {
    diagnostics.retain_mut(|diagnostic| {
        let Some(code @ (MISSING_MODULE | MISSING_SIDE_EFFECT_MODULE)) = diagnostic.code else {
            return true;
        };
        let Some(specifier) = quoted_vue_specifier(&diagnostic.message) else {
            return true;
        };
        let Some(target) = project.denied_javascript_import(&diagnostic.file, specifier) else {
            return true;
        };
        if code == MISSING_SIDE_EFFECT_MODULE {
            return false;
        }
        let target = target.to_string_lossy().replace('\\', "/");
        diagnostic.message = cstr!(
            "Could not find a declaration file for module '{specifier}'. '{target}' implicitly has an 'any' type."
        );
        diagnostic.code = Some(UNTYPED_MODULE);
        true
    });
}

fn quoted_vue_specifier(message: &str) -> Option<&str> {
    let (_, rest) = message.split_once('\'')?;
    let (specifier, _) = rest.split_once('\'')?;
    specifier.ends_with(".vue").then_some(specifier)
}
