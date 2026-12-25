use corsa::api::ProjectSession;
use std::path::PathBuf;
use vize_shared_lib::String;

mod batch;
mod boolean;
mod checker_memo;
mod expression_facts;
mod promise_facts;
mod relations;
mod type_node_facts;
mod type_shape;

pub(in crate::linter) use expression_facts::{
    ComputedMemberQuery, ExpressionFact, ExpressionQuery, Facets, HeritageQuery, PathStep, detail,
};
pub(in crate::linter) use relations::{
    AssertionAsk, AssertionContext, ContextSource, DeclaredDefaultAsk, DeprecationAsk,
    DeprecationKind, EnumCallArgument, EnumCallAsk, EnumCheckAsk, EnumMismatch, EnumReceiver,
    HeritageSource, Literal, NonNullAsk, PropertyContext, RelationReply, RelationRequest,
    ReturnAsk, Shape, Span, flags as type_flags,
};
pub(in crate::linter) use type_shape::{PredicateRequest, ShapeRequest};
mod errors;
mod paths;
mod probe;
mod session;
mod snapshot_answers;
mod utf16;
mod virtual_documents;
mod vue_dependencies;

pub(in crate::linter) use paths::{
    effective_tsconfig_for_source, resolve_project_root, validate_tsconfig,
};

#[cfg(test)]
mod tests;

pub(super) type TypeProbe = corsa::api::TypeProbe;

/// Keep a rewritten module path inside its authored string delimiter.
pub(in crate::linter) fn escape_specifier(value: &str, quote: u8) -> String {
    let mut escaped = String::with_capacity(value.len());
    for character in value.chars() {
        match character {
            '\\' => escaped.push_str("\\\\"),
            '\n' => escaped.push_str("\\n"),
            '\r' => escaped.push_str("\\r"),
            '\t' => escaped.push_str("\\t"),
            '\u{2028}' => escaped.push_str("\\u2028"),
            '\u{2029}' => escaped.push_str("\\u2029"),
            character if character == char::from(quote) => {
                escaped.push('\\');
                escaped.push(character);
            }
            character if character < '\u{20}' => {
                escaped.push_str(&vize_shared_lib::cstr!("\\u{:04x}", character as u32));
            }
            character => escaped.push(character),
        }
    }
    escaped
}

/// One document in a published snapshot. Its wire path and import map
/// stay paired even while another worker queries a different file.
pub(in crate::linter) struct DocumentQuery<'a> {
    session: &'a ProjectSession,
    answers: &'a snapshot_answers::SnapshotAnswers,
    virtual_file_wire: String,
    document: &'a virtual_documents::OpenedDocument,
    pub(in crate::linter) no_unchecked_indexed_access: bool,
}

pub(crate) struct CorsaTypeAwareSession {
    session: ProjectSession,
    /// Replaced whenever `session` moves to another snapshot.
    answers: snapshot_answers::SnapshotAnswers,
    executable: PathBuf,
    project_root: PathBuf,
    tsconfig_path: Option<PathBuf>,
    session_root: PathBuf,
    supports_overlay_updates: bool,
    overlay_version: i32,
    dependency_paths: vize_shared_lib::FxHashSet<PathBuf>,
    dependency_cache: vize_shared_lib::FxHashMap<PathBuf, vue_dependencies::CachedDocument>,
    vue_path_aliases: vue_dependencies::PathAliases,
    opened_documents: vize_shared_lib::FxHashMap<String, virtual_documents::OpenedDocument>,
    published: virtual_documents::PublishedDocuments,
    #[cfg(test)]
    last_refresh: virtual_documents::RefreshCounts,
    closed: bool,
    /// `compilerOptions.noUncheckedIndexedAccess` of the session tsconfig.
    no_unchecked_indexed_access: bool,
}

impl CorsaTypeAwareSession {
    pub(in crate::linter) fn query_error(&self, message: &str) -> String {
        vize_shared_lib::cstr!(
            "Native TypeScript runtime {} failed: {message}",
            self.executable.display()
        )
    }
}

impl Drop for CorsaTypeAwareSession {
    fn drop(&mut self) {
        self.close();
    }
}

/// Remove this process's session directories under the project roots of
/// `files`.
///
/// Only [`paths::allocate_session_root`] names such a directory, so a process
/// that never allocated one has nothing to remove and skips the walk. Without
/// type-aware rules that walk cost one `getcwd` and about two `stat`s per
/// ancestor directory for every linted file. Files in one directory share a
/// project root, so each directory resolves once.
pub(super) fn remove_finished_process_sessions(files: &[std::path::PathBuf]) {
    if !paths::allocated_any_session_root() {
        return;
    }
    let mut directories = vize_shared_lib::FxHashSet::default();
    let mut roots = vize_shared_lib::FxHashSet::default();
    for file in files {
        if !directories.insert(file.parent().unwrap_or(file)) {
            continue;
        }
        let root = paths::resolve_project_root(file.to_string_lossy().as_ref());
        if roots.insert(root.clone()) {
            paths::remove_finished_process_sessions(&root);
        }
    }
}
