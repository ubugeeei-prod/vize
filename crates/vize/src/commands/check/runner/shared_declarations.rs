//! Declarations one program of a check emits for the programs that import its
//! sources, the way `tsc -b` hands a referenced project's output to its
//! importers instead of checking its sources again.
//!
//! A referenced program emits on its own check thread, beside the next
//! preparations. A preparation that reaches a source of an emitting program
//! waits for that emit alone, so it sees exactly what a serial run would.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};

use vize_l0::{FxHashMap, String, cstr};

use super::execution::PendingProgram;
use crate::commands::check::path_cache::CanonicalPathCache;

/// `VIZE_CHECK_SHARE_DECLARATIONS=0` keeps every program on sources, for
/// paired measurements and as an escape hatch.
pub(super) fn sharing_enabled() -> bool {
    !matches!(
        std::env::var("VIZE_CHECK_SHARE_DECLARATIONS").as_deref(),
        Ok("0")
    )
}

/// What an emit produced: (source, declaration) pairs, or why it failed.
type EmitOutcome = Result<Vec<(PathBuf, PathBuf)>, String>;

/// Emits in flight, by owner config; `None` until the emit finishes.
#[derive(Default)]
struct EmitBoard {
    outcomes: Mutex<FxHashMap<PathBuf, Option<EmitOutcome>>>,
    finished: Condvar,
}

#[derive(Default)]
pub(super) struct SharedDeclarations {
    /// Removed with the run; checks have joined by then.
    dir: Option<tempfile::TempDir>,
    programs: usize,
    board: Arc<EmitBoard>,
    /// Owner config to its emitted declarations, by canonical source path.
    emitted: FxHashMap<PathBuf, FxHashMap<PathBuf, PathBuf>>,
}

/// One program's pending emit, run on its check thread by [`Self::publish`].
pub(super) struct DeclarationEmit {
    owner: PathBuf,
    out_dir: PathBuf,
    board: Arc<EmitBoard>,
}

impl DeclarationEmit {
    /// Emit `program`'s declarations and hand them to the preparations
    /// waiting for them.
    pub(super) fn publish(&self, program: &PendingProgram) -> Result<(), String> {
        let outcome = program.share_declarations(&self.out_dir);
        let failure = outcome.as_ref().err().cloned();
        self.board
            .outcomes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(self.owner.clone(), Some(outcome));
        self.board.finished.notify_all();
        failure.map_or(Ok(()), Err)
    }
}

impl Drop for DeclarationEmit {
    /// An emit that never ran (its thread panicked first) must not leave a
    /// preparation waiting.
    fn drop(&mut self) {
        let mut outcomes = self
            .board
            .outcomes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(outcome @ None) = outcomes.get_mut(&self.owner) {
            *outcome = Some(Err(cstr!(
                "declarations of {} were never emitted",
                self.owner.display()
            )));
            self.board.finished.notify_all();
        }
    }
}

impl SharedDeclarations {
    /// The declaration an earlier program emitted for `canonical_source`,
    /// waiting for that program's emit if it is still running.
    pub(super) fn declaration_for(
        &mut self,
        owner: &Path,
        canonical_source: &Path,
        canonical_paths: &mut CanonicalPathCache,
    ) -> Result<Option<&Path>, String> {
        if !self.emitted.contains_key(owner)
            && let Some(outcome) = self.wait_for(owner)
        {
            self.record(owner.to_path_buf(), outcome?, canonical_paths);
        }
        Ok(self
            .emitted
            .get(owner)
            .and_then(|declarations| declarations.get(canonical_source))
            .map(PathBuf::as_path))
    }

    /// Start `owner`'s emit into a fresh output directory. Its check thread
    /// runs it with [`DeclarationEmit::publish`].
    pub(super) fn begin_emit(&mut self, owner: PathBuf) -> Result<DeclarationEmit, String> {
        let out_dir = self.next_out_dir()?;
        self.board
            .outcomes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(owner.clone(), None);
        Ok(DeclarationEmit {
            owner,
            out_dir,
            board: Arc::clone(&self.board),
        })
    }

    /// Take `owner`'s finished emit, waiting while it runs. `None` when
    /// `owner` never began one or it was already taken.
    fn wait_for(&self, owner: &Path) -> Option<EmitOutcome> {
        let mut outcomes = self
            .board
            .outcomes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        loop {
            match outcomes.get_mut(owner) {
                None => return None,
                Some(Some(_)) => return outcomes.remove(owner).flatten(),
                Some(None) => {
                    outcomes = self
                        .board
                        .finished
                        .wait(outcomes)
                        .unwrap_or_else(std::sync::PoisonError::into_inner);
                }
            }
        }
    }

    /// A fresh output directory for the next program's emit.
    fn next_out_dir(&mut self) -> Result<PathBuf, String> {
        if self.dir.is_none() {
            self.dir = Some(
                tempfile::Builder::new()
                    .prefix("vize-check-declarations-")
                    .tempdir()
                    .map_err(|error| {
                        cstr!("Failed to create a directory for shared declarations: {error}")
                    })?,
            );
        }
        let Some(dir) = self.dir.as_ref() else {
            return Err("shared declaration directory was not created".into());
        };
        self.programs += 1;
        let out_dir = dir.path().join(cstr!("program-{}", self.programs).as_str());
        std::fs::create_dir_all(&out_dir).map_err(|error| {
            cstr!(
                "Failed to create {} for shared declarations: {error}",
                out_dir.display()
            )
        })?;
        Ok(out_dir)
    }

    /// Remember what `owner` emitted, keyed by canonical source.
    fn record(
        &mut self,
        owner: PathBuf,
        declarations: Vec<(PathBuf, PathBuf)>,
        canonical_paths: &mut CanonicalPathCache,
    ) {
        let entries = self.emitted.entry(owner).or_default();
        for (source, declaration) in declarations {
            entries.insert(canonical_paths.canonicalize(&source), declaration);
        }
    }
}
