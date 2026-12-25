//! The life of one checker session: start it, publish files, close it.
//!
//! The requests of the checker API are async and generic, so every crate that
//! awaits one compiles its own copy of the transport below it. A crate that
//! only wants a session calls these functions instead.

use corsa::{
    Result,
    api::{ApiSpawnConfig, DocumentIdentifier, FileChanges, OverlayChanges, ProjectSession},
    runtime::block_on,
};

/// Start the checker for the project of `tsconfig`. `preferred` names the
/// document whose project is wanted when several projects contain it.
pub fn start(
    config: ApiSpawnConfig,
    tsconfig: &str,
    preferred: Option<DocumentIdentifier>,
) -> Result<ProjectSession> {
    block_on(ProjectSession::spawn(config, tsconfig, preferred))
}

/// Whether the checker takes unsaved text with a snapshot update.
pub fn supports_overlay_updates(session: &ProjectSession) -> bool {
    block_on(session.describe_capabilities())
        .is_ok_and(|capabilities| capabilities.overlay.update_snapshot_overlay_changes)
}

/// Publish changed files, and unsaved text when `overlays` holds any.
pub fn refresh(
    session: &mut ProjectSession,
    files: Option<FileChanges>,
    overlays: Option<OverlayChanges>,
) -> Result<()> {
    block_on(session.refresh_with_overlay_changes(files, overlays))
}

/// Stop the checker.
pub fn close(session: &ProjectSession) -> Result<()> {
    block_on(session.close())
}
