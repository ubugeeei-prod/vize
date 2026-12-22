//! One include-root walk shared by every reader of the same program.
//!
//! A command-line check that opens a content-mapper project lists the
//! project's inputs on a worker to prefetch their transforms, while
//! `openProject` collects the same program's declarations, and possibly
//! whether it selects any input at all, on the reader. Each of those is the
//! same walk of the same include roots under a different
//! [`InputSelection`]. Through one [`ProgramInputWalk`] the first reader
//! walks once, listing every input, and every other reader selects from that
//! listing; a reader that arrives while the walk runs waits for it instead of
//! walking again.
//!
//! A selection read from the listing equals the selection's own walk: the
//! walks enter the same directories, a declaration-only walk keeps exactly
//! the listed inputs whose directory-entry name is a declaration name, and
//! one stops at its first input only to answer whether the listing is empty.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use super::collect::IncludeRootScan;
use super::matching::is_declaration_name;
use super::spec::InputSelection;

/// The include-root walk of one tsconfig program, listing every input, once
/// for every reader of that program.
#[derive(Debug, Default)]
pub(crate) struct ProgramInputWalk {
    listing: OnceLock<Listing>,
}

#[derive(Debug)]
struct Listing {
    key: WalkKey,
    files: Vec<PathBuf>,
    covered_project_hidden_roots: bool,
    used_linked_walk: bool,
    include_hidden_declarations: bool,
}

/// What decides one program's include-root walk besides its selection.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct WalkKey {
    /// The normalized project root the include roots are walked from.
    pub(super) project_root: PathBuf,
    /// The normalized tsconfig whose `include` and `exclude` are matched.
    pub(super) tsconfig: PathBuf,
    pub(super) include_js: bool,
    pub(super) include_jsx: bool,
}

impl ProgramInputWalk {
    /// The walk of `key` under `selection`, and whether it passed an input,
    /// as `walk_selection` itself returns them. The first reader lists every
    /// input through `walk_all`. A reader of another program walks privately.
    pub(super) fn select(
        &self,
        key: WalkKey,
        selection: InputSelection,
        include_hidden_declarations: bool,
        walk_all: impl FnOnce() -> IncludeRootScan,
        walk_selection: impl FnOnce() -> IncludeRootScan,
    ) -> IncludeRootScan {
        let listing = self.listing.get_or_init(|| {
            let scan = walk_all();
            Listing {
                key: key.clone(),
                files: scan.files,
                covered_project_hidden_roots: scan.covered_project_hidden_roots,
                used_linked_walk: scan.used_linked_walk,
                include_hidden_declarations,
            }
        });
        // The regular walk never selects declarations below a hidden
        // directory; only the linked walk couples that policy to its listing.
        if listing.key != key
            || (listing.used_linked_walk
                && listing.include_hidden_declarations != include_hidden_declarations)
        {
            return walk_selection();
        }
        let files = &listing.files;
        let any = !files.is_empty();
        let (selected, noted) = match selection {
            InputSelection::All => (files.clone(), any),
            InputSelection::Any => (files.iter().take(1).cloned().collect(), any),
            InputSelection::Declarations | InputSelection::DeclarationsNotingAny => {
                let declarations = files
                    .iter()
                    .filter(|path| names_declaration(path))
                    .cloned()
                    .collect::<Vec<_>>();
                // A declaration-only walk notes an input it returns; only the
                // noting walk also notes the ordinary inputs it passes.
                let noted = if selection == InputSelection::DeclarationsNotingAny {
                    any
                } else {
                    !declarations.is_empty()
                };
                (declarations, noted)
            }
        };
        IncludeRootScan {
            files: selected,
            noted,
            covered_project_hidden_roots: listing.covered_project_hidden_roots,
            used_linked_walk: listing.used_linked_walk,
        }
    }
}

/// A listed path keeps its directory-entry name, which a declaration-only
/// walk decides by.
fn names_declaration(path: &Path) -> bool {
    path.file_name().is_some_and(is_declaration_name)
}

#[cfg(test)]
mod tests;
