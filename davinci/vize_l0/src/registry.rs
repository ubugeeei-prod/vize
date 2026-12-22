//! L0 input-dialect registry.
//!
//! This is the only L0 module that names concrete input variants. The
//! resolved [`FileDialect`] crosses every later level as one value; consumers
//! ask their own level registry for hooks instead of rematching these axes.

use crate::{
    FileDialect, Lang, ProfileKind, TemplateSyntaxMode,
    config::VueVersion,
    dialect::{FileKind, ModuleFormat, ScriptKind, VueDialect, detect_petite_vue_document},
};

const fn script(lang: Lang, jsx: bool, module: ModuleFormat) -> FileKind {
    FileKind::Script(ScriptKind {
        lang,
        jsx,
        declaration: false,
        module,
    })
}

/// Every source extension Vize reads and the kind it selects, in display
/// order. A `.d` before a TypeScript extension without JSX marks a
/// declaration file of the same shape.
pub(crate) const FILE_KINDS: &[(&str, FileKind)] = &[
    ("vue", FileKind::Sfc),
    ("html", FileKind::Document),
    ("htm", FileKind::Document),
    ("js", script(Lang::Js, false, ModuleFormat::Package)),
    ("mjs", script(Lang::Js, false, ModuleFormat::Esm)),
    ("cjs", script(Lang::Js, false, ModuleFormat::CommonJs)),
    ("ts", script(Lang::Ts, false, ModuleFormat::Package)),
    ("mts", script(Lang::Ts, false, ModuleFormat::Esm)),
    ("cts", script(Lang::Ts, false, ModuleFormat::CommonJs)),
    ("jsx", script(Lang::Js, true, ModuleFormat::Package)),
    ("tsx", script(Lang::Ts, true, ModuleFormat::Package)),
    ("tsrx", FileKind::Tsrx),
];

/// Resolve the kind a file name selects.
#[must_use]
pub fn file_kind(name: &str) -> Option<FileKind> {
    let (stem, extension) = name.rsplit_once('.')?;
    if stem.is_empty() {
        return None;
    }
    let (_, kind) = FILE_KINDS.iter().find(|(known, _)| *known == extension)?;
    Some(match *kind {
        FileKind::Script(script)
            if matches!(script.lang, Lang::Ts) && !script.jsx && stem.ends_with(".d") =>
        {
            FileKind::Script(ScriptKind {
                declaration: true,
                ..script
            })
        }
        kind => kind,
    })
}

/// Resolve a Vue component descriptor from its configured axes.
#[must_use]
pub const fn component(
    version: VueVersion,
    framework: VueDialect,
    syntax: TemplateSyntaxMode,
    lang: Lang,
) -> FileDialect {
    FileDialect::resolved(version, framework, syntax, ProfileKind::Component, lang)
}

/// Resolve a standalone HTML descriptor after structural petite-vue
/// detection. An explicit framework selector always wins.
#[must_use]
pub fn document(
    configured: Option<VueDialect>,
    content: &str,
    syntax: TemplateSyntaxMode,
    lang: Lang,
) -> FileDialect {
    FileDialect::resolved(
        VueVersion::V3,
        standalone_html_dialect(configured, content),
        syntax,
        ProfileKind::Document,
        lang,
    )
}

/// Resolve the framework selector for a standalone HTML document.
#[must_use]
pub fn standalone_html_dialect(configured: Option<VueDialect>, content: &str) -> VueDialect {
    match configured {
        Some(dialect) => dialect,
        None if detect_petite_vue_document(content) => VueDialect::PetiteVue,
        None => VueDialect::Vue,
    }
}

/// Whether compatibility quirks are active for this file.
#[must_use]
pub const fn is_quirks(syntax: TemplateSyntaxMode) -> bool {
    matches!(syntax, TemplateSyntaxMode::Quirks)
}

/// Whether the descriptor selects a component read as Vue 3, independent of
/// recovery policy and embedded language.
#[must_use]
pub const fn is_vue3_component(dialect: FileDialect) -> bool {
    matches!(
        (dialect.version(), dialect.framework(), dialect.profile()),
        (
            VueVersion::V3 | VueVersion::V4,
            VueDialect::Vue,
            ProfileKind::Component
        )
    )
}

/// Whether this is the standard recovery policy for a Vue component at the
/// requested version. Language remains an independent resolved field.
#[must_use]
pub fn is_standard_vue_component(dialect: FileDialect, version: VueVersion) -> bool {
    dialect.version() == version
        && matches!(dialect.framework(), VueDialect::Vue)
        && matches!(dialect.syntax(), TemplateSyntaxMode::Standard)
        && matches!(dialect.profile(), ProfileKind::Component)
}

/// Whether this is the standard recovery policy for a component read as Vue 3.
#[must_use]
pub const fn is_standard_vue3_component(dialect: FileDialect) -> bool {
    is_vue3_component(dialect) && matches!(dialect.syntax(), TemplateSyntaxMode::Standard)
}

/// Whether this is a petite-vue standalone document.
#[must_use]
pub const fn is_petite_document(dialect: FileDialect) -> bool {
    matches!(
        (dialect.framework(), dialect.profile()),
        (VueDialect::PetiteVue, ProfileKind::Document)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_resolves_each_axis_once() {
        let vue1 = component(
            VueVersion::V1,
            VueDialect::Vue,
            TemplateSyntaxMode::Quirks,
            Lang::Ts,
        );
        assert_eq!(vue1.version(), VueVersion::V1);
        assert!(is_quirks(vue1.syntax()));
        assert!(!is_vue3_component(vue1));

        let petite = document(
            None,
            r#"<script src="petite-vue"></script>"#,
            TemplateSyntaxMode::Standard,
            Lang::Js,
        );
        assert!(is_petite_document(petite));
    }
}
