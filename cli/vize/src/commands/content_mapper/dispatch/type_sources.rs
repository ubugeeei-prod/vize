//! Imported type modules shared while transforms overlap.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use vize_content_mapper_typechecker::ContentMapperTypeSources;

/// Oldest imported-type snapshot a starting transform may still join.
pub(super) const TYPE_SOURCE_MAX_AGE: Duration = Duration::from_secs(1);

/// Imported type modules shared while transforms overlap. A host burst reads
/// each dependency once. An idle server, or a snapshot older than
/// [`TYPE_SOURCE_MAX_AGE`], reads the filesystem again.
#[derive(Default)]
pub(super) struct SharedTypeSources {
    state: Mutex<TypeSourceGeneration>,
}

#[derive(Default)]
struct TypeSourceGeneration {
    active: usize,
    /// One snapshot per opened tsconfig: a snapshot binds its project's
    /// `paths`, so projects with different configs never share one.
    current: Vec<(Option<PathBuf>, ContentMapperTypeSources, Instant)>,
}

impl SharedTypeSources {
    pub(super) fn acquire(&self, config: Option<&Path>) -> ContentMapperTypeSources {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.active += 1;
        if let Some((_, sources, created)) = state
            .current
            .iter()
            .find(|(owner, _, _)| owner.as_deref() == config)
            && created.elapsed() < TYPE_SOURCE_MAX_AGE
        {
            return sources.clone();
        }
        let sources = config.map_or_else(
            ContentMapperTypeSources::default,
            ContentMapperTypeSources::for_tsconfig,
        );
        state
            .current
            .retain(|(owner, _, _)| owner.as_deref() != config);
        state.current.push((
            config.map(Path::to_path_buf),
            sources.clone(),
            Instant::now(),
        ));
        sources
    }

    pub(super) fn release(&self) {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.active = state.active.saturating_sub(1);
        if state.active == 0 {
            state.current.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::SharedTypeSources;

    #[test]
    fn overlapping_transforms_share_type_sources_until_idle() {
        let shared = SharedTypeSources::default();
        let first = shared.acquire(None);
        let overlapping = shared.acquire(None);
        assert_eq!(first, overlapping);
        shared.release();
        let joined = shared.acquire(None);
        assert_eq!(first, joined);
        shared.release();
        shared.release();
        let after_idle = shared.acquire(None);
        assert_ne!(first, after_idle);
        shared.release();
    }

    #[test]
    fn projects_with_different_tsconfigs_never_share_type_sources() {
        use std::path::Path;

        let shared = SharedTypeSources::default();
        let app = shared.acquire(Some(Path::new("/project/tsconfig.app.json")));
        let node = shared.acquire(Some(Path::new("/project/tsconfig.node.json")));
        assert_ne!(app, node);
        let joined = shared.acquire(Some(Path::new("/project/tsconfig.app.json")));
        assert_eq!(app, joined);
        let unbound = shared.acquire(None);
        assert_ne!(app, unbound);
        for _ in 0..4 {
            shared.release();
        }
    }
}
