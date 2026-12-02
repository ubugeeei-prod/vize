//! Ordered, bounded registration of contiguous reachable source siblings.

use std::borrow::Cow;
use std::path::PathBuf;

use rayon::prelude::*;
use vize_carton::FxHashMap;

use super::{
    RuntimePropResolveCache, VirtualProject, build_registered_file, is_musea_art_vue_path,
};

const GROUP_LIMIT: usize = 8;
const PARALLEL_VUE_MINIMUM: usize = 4;

pub(in crate::batch::virtual_project) struct PendingSources {
    sources: Vec<PathBuf>,
    batching: bool,
}

impl PendingSources {
    pub(in crate::batch::virtual_project) fn new(specifier_upper_bound: usize) -> Self {
        Self {
            sources: Vec::new(),
            batching: specifier_upper_bound >= PARALLEL_VUE_MINIMUM,
        }
    }

    pub(in crate::batch::virtual_project) fn register(
        &mut self,
        project: &mut VirtualProject,
        key: PathBuf,
        overlays: &FxHashMap<PathBuf, &str>,
        shared: &RuntimePropResolveCache,
        queue: &mut Vec<PathBuf>,
        may_have_authored_vue_ts: &mut bool,
    ) {
        // Scripts remain immediate and allocation-free. Keep Musea ordered
        // with the project-wide ambient stub registration.
        if !self.batching
            || key.extension().is_none_or(|extension| extension != "vue")
            || is_musea_art_vue_path(&key)
        {
            self.flush(project, overlays, shared, queue, may_have_authored_vue_ts);
            if register_one(project, &key, overlays, shared) {
                *may_have_authored_vue_ts |= project.source_has_authored_vue_ts_specifiers(&key);
                queue.push(key);
            }
            return;
        }
        self.sources.push(key);
        if self.sources.len() == GROUP_LIMIT {
            self.flush(project, overlays, shared, queue, may_have_authored_vue_ts);
        }
    }

    pub(in crate::batch::virtual_project) fn flush(
        &mut self,
        project: &mut VirtualProject,
        overlays: &FxHashMap<PathBuf, &str>,
        shared: &RuntimePropResolveCache,
        queue: &mut Vec<PathBuf>,
        may_have_authored_vue_ts: &mut bool,
    ) {
        if self
            .sources
            .iter()
            .filter(|path| path.extension().is_some_and(|e| e == "vue"))
            .count()
            < PARALLEL_VUE_MINIMUM
        {
            for key in self.sources.drain(..) {
                if register_one(project, &key, overlays, shared) {
                    *may_have_authored_vue_ts |=
                        project.source_has_authored_vue_ts_specifiers(&key);
                    queue.push(key);
                }
            }
            return;
        }
        let contexts = self
            .sources
            .iter()
            .map(|path| project.path_build_context(path, None))
            .collect::<Vec<_>>();
        let built = self
            .sources
            .par_iter()
            .zip(contexts)
            .map(|(path, context)| {
                // Derived maps drop on this worker; only the walk's immutable
                // imported sources and directory probes are shared across roots.
                let root_cache = shared.with_shared_type_sources();
                let context = super::VirtualBuildContext {
                    runtime_prop_resolve_cache: Some(&root_cache),
                    ..context
                };
                let content = match overlays.get(path) {
                    Some(content) => Cow::Borrowed(*content),
                    None => Cow::Owned(vize_carton::profile!(
                        "canon.file.read",
                        std::fs::read_to_string(path)
                    )?),
                };
                build_registered_file(path, content, context)
            })
            .collect::<Vec<_>>();
        for (key, result) in self.sources.drain(..).zip(built) {
            // Inferred siblings are lenient independently: one unreadable or
            // malformed source never discards other successful registrations.
            if let Ok(registered) = result
                && project.absorb_registered_file(registered).is_ok()
            {
                *may_have_authored_vue_ts |= project.source_has_authored_vue_ts_specifiers(&key);
                queue.push(key);
            }
        }
    }
}

fn register_one(
    project: &mut VirtualProject,
    key: &std::path::Path,
    overlays: &FxHashMap<PathBuf, &str>,
    shared: &RuntimePropResolveCache,
) -> bool {
    let root_cache = shared.with_shared_type_sources();
    match overlays.get(key) {
        Some(content) => project
            .register_content_with_prop_cache(key, content, Some(&root_cache))
            .is_ok(),
        None => match vize_carton::profile!("canon.file.read", std::fs::read_to_string(key)) {
            Ok(content) => project
                .register_content_with_prop_cache(key, &content, Some(&root_cache))
                .is_ok(),
            Err(_) => false,
        },
    }
}
