//! Register the dependencies one walk importer newly reaches.

use std::borrow::Cow;
use std::path::PathBuf;

use rayon::prelude::*;
use vize_carton::{FxHashMap, profile};

use super::super::VirtualProject;
use super::super::art_usage::is_musea_art_vue_path;
use super::super::build::build_registered_file;
use super::super::setup_props::RuntimePropResolveCache;

impl VirtualProject {
    /// Register `reached` exactly as a loop of
    /// [`Self::register_content_with_prop_cache`] calls would, and return the
    /// paths that registered, in order. A build reads only the project's
    /// configuration and the walk's shared type sources, never an earlier
    /// absorption, so the builds run in parallel and only absorbing stays
    /// sequential. An art file adds the `defineArt` stub that later builds
    /// read, so a set with one keeps the sequential loop.
    ///
    /// A reachable dependency is inferred, not requested: an unreadable file or
    /// a malformed sibling-package SFC must not abort the check the user asked
    /// for, so a failed registration leaves that one import on the ambient stub.
    pub(in crate::batch::virtual_project) fn register_reached_dependencies(
        &mut self,
        reached: Vec<PathBuf>,
        overlays: &FxHashMap<PathBuf, &str>,
        cache: &RuntimePropResolveCache,
    ) -> Vec<PathBuf> {
        if reached.len() <= 1 || reached.iter().any(|path| is_musea_art_vue_path(path)) {
            return reached
                .into_iter()
                .filter(|path| {
                    let root_cache = cache.with_shared_type_sources();
                    match overlays.get(path) {
                        Some(content) => {
                            self.register_content_with_prop_cache(path, content, Some(&root_cache))
                        }
                        None => match profile!("canon.file.read", std::fs::read_to_string(path)) {
                            Ok(content) => self.register_content_with_prop_cache(
                                path,
                                &content,
                                Some(&root_cache),
                            ),
                            Err(error) => Err(error.into()),
                        },
                    }
                    .is_ok()
                })
                .collect();
        }
        let built = reached
            .par_iter()
            .map(|path| {
                let root_cache = cache.with_shared_type_sources();
                let content = match overlays.get(path) {
                    Some(content) => Cow::Borrowed(*content),
                    None => Cow::Owned(profile!("canon.file.read", std::fs::read_to_string(path))?),
                };
                build_registered_file(
                    path,
                    content,
                    self.path_build_context(path, Some(&root_cache)),
                )
            })
            .collect::<Vec<_>>();
        reached
            .into_iter()
            .zip(built)
            .filter_map(|(path, built)| {
                self.absorb_registered_file(built.ok()?).ok()?;
                Some(path)
            })
            .collect()
    }
}
