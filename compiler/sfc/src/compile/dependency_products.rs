//! Explicit dependency products for the native batch boundary.

use std::cell::Cell;

use crate::script::{BatchDependencyNames, SharedDependencyPaths};
use crate::types::SfcCompileResult;
use vize_shared_lib::String;

use super::entry::SfcTargetsCompileResult;

#[derive(Default)]
pub(super) struct DependencyProducts {
    owned: Vec<String>,
    shared: Option<Box<SharedDependencyPaths>>,
}

impl DependencyProducts {
    pub(super) fn new(owned: Vec<String>, shared: Option<Box<SharedDependencyPaths>>) -> Self {
        Self { owned, shared }
    }

    pub(super) fn finish(self, capture: Option<&DependencyCapture<'_>>) -> Vec<String> {
        finish(capture, self.owned, self.shared.map(|paths| *paths))
    }

    pub(super) fn into_paths(self) -> SharedDependencyPaths {
        paths(self.owned, self.shared.map(|paths| *paths))
    }
}

/// A compiled product whose imported watch names remain immutable and shared.
/// Existing compiler APIs continue returning the ordinary owned product.
#[doc(hidden)]
pub struct SfcSharedCompileResult {
    product: SfcCompileResult,
    paths: SharedDependencyPaths,
}

impl SfcSharedCompileResult {
    pub(super) fn new(product: SfcCompileResult, paths: SharedDependencyPaths) -> Self {
        Self { product, paths }
    }

    /// Materialize the original Rust result, preserving preprocessor prefix order.
    pub fn into_owned(mut self) -> SfcCompileResult {
        self.product.dependencies.extend(self.paths.into_owned());
        self.product
    }

    /// Move the compiled product and its imported dependency data together.
    /// The product itself still contains its preprocessor dependency inputs.
    pub fn into_parts(self) -> (SfcCompileResult, SharedDependencyPaths) {
        (self.product, self.paths)
    }
}

/// Target results with the same dependency placement as the owned target API.
#[doc(hidden)]
pub struct SfcSharedTargetsCompileResult {
    product: SfcTargetsCompileResult,
    paths: Option<Vec<SharedDependencyPaths>>,
}

impl SfcSharedTargetsCompileResult {
    pub(super) fn new(
        product: SfcTargetsCompileResult,
        paths: Option<Vec<SharedDependencyPaths>>,
    ) -> Self {
        Self { product, paths }
    }

    /// Materialize each successful target's original independent watch vector.
    pub fn into_owned(mut self) -> SfcTargetsCompileResult {
        if let Some(paths) = self.paths {
            for (result, paths) in self.product.results.iter_mut().zip(paths) {
                if let Ok(result) = result {
                    result.dependencies.extend(paths.into_owned());
                }
            }
        }
        self.product
    }

    /// Move target products and their paired dependency data to the boundary.
    pub fn into_parts(self) -> (SfcTargetsCompileResult, Option<Vec<SharedDependencyPaths>>) {
        (self.product, self.paths)
    }
}

/// A per-component output parameter paired with the returned shared product.
/// It is borrowed explicitly through Prelude and never enters TLS or a project.
pub(super) struct DependencyCapture<'a> {
    pub(super) names: &'a BatchDependencyNames,
    single: Cell<SharedDependencyPaths>,
    targets: Cell<Option<Vec<SharedDependencyPaths>>>,
}

impl<'a> DependencyCapture<'a> {
    pub(super) fn new(names: &'a BatchDependencyNames) -> Self {
        Self {
            names,
            single: Cell::default(),
            targets: Cell::default(),
        }
    }

    pub(super) fn take_single(self) -> SharedDependencyPaths {
        self.single.into_inner()
    }

    pub(super) fn take_targets(self) -> Option<Vec<SharedDependencyPaths>> {
        self.targets.into_inner()
    }

    pub(super) fn targets(&self, paths: SharedDependencyPaths, product: &SfcTargetsCompileResult) {
        if paths.is_empty() {
            return;
        }
        let shared = product.dependencies_shared;
        let paths = product
            .results
            .iter()
            .enumerate()
            .map(|(index, result)| {
                if result.is_ok() && (!shared || index == 0) {
                    paths.clone()
                } else {
                    SharedDependencyPaths::default()
                }
            })
            .collect();
        self.targets.set(Some(paths));
    }
}

pub(super) fn paths(
    owned: Vec<String>,
    shared: Option<SharedDependencyPaths>,
) -> SharedDependencyPaths {
    let mut paths = shared.unwrap_or_default();
    paths.extend_owned(owned);
    paths
}

pub(super) fn finish(
    capture: Option<&DependencyCapture<'_>>,
    owned: Vec<String>,
    shared: Option<SharedDependencyPaths>,
) -> Vec<String> {
    if let Some(capture) = capture {
        let paths = paths(owned, shared);
        if !paths.is_empty() {
            capture.single.set(paths);
        }
        Vec::new()
    } else if let Some(shared) = shared {
        let mut owned = owned;
        owned.extend(shared.into_owned());
        owned.sort();
        owned.dedup();
        owned
    } else {
        owned
    }
}
