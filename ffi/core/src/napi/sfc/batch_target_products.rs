//! Keep the public owned target reference beside call-scoped native products.

use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_compiler_sfc::script::SfcTypeProject;
use vize_compiler_sfc::{
    SfcCompileExperimentalOptions, SfcCompileOptions, SfcCompileTarget, SfcDescriptor,
    SfcTargetsCompileResult, SharedDependencyPaths, compile_sfc_for_adapter_targets_with_project,
    compile_sfc_for_adapter_targets_with_shared_dependencies,
};

use super::batch_products::{BatchProducts, OwnedProducts, SharedBatch, SharedProducts, SharedRow};
use super::batch_targets::{BatchCompileTargetsResultNapi, leave_out_shared_dependencies};
use super::types::{BatchCompileResultWithFilesNapi, BatchFileResultNapi};
use crate::dependency_paths::Paths;

pub(super) struct TargetsCompileCall<'a, 'source> {
    pub descriptor: &'a SfcDescriptor<'source>,
    pub options: &'a SfcCompileOptions,
    pub targets: &'a [SfcCompileTarget],
    pub template_syntax: TemplateSyntaxMode,
    pub custom_elements: &'a CustomElementMatcher,
    pub codegen_options: &'a CodegenOptions,
    pub experimentals: &'a SfcCompileExperimentalOptions,
    pub nuxt_page_meta: bool,
    pub project: Option<&'a SfcTypeProject>,
}

pub(super) trait TargetProducts: BatchProducts {
    type Targets: Send;

    fn compile_targets(
        &self,
        call: TargetsCompileCall<'_, '_>,
    ) -> (SfcTargetsCompileResult, Option<Vec<Self::Paths>>);
    fn has_dependencies(row: &Self::Row) -> bool;
    fn leave_out_shared_dependencies(row: &mut [(Self::Row, bool)]) -> bool;
    fn push_row(batch: &mut Self::Batch, row: Self::Row, compiled: bool);
    fn targets(
        targets: Vec<Self::Batch>,
        dependencies_shared: Vec<bool>,
        time_ms: f64,
    ) -> Self::Targets;
}

impl TargetProducts for OwnedProducts {
    type Targets = BatchCompileTargetsResultNapi;

    fn compile_targets(
        &self,
        call: TargetsCompileCall<'_, '_>,
    ) -> (SfcTargetsCompileResult, Option<Vec<()>>) {
        (
            compile_sfc_for_adapter_targets_with_project(
                call.descriptor,
                call.options,
                call.targets,
                call.template_syntax,
                call.custom_elements,
                call.codegen_options,
                call.experimentals,
                call.nuxt_page_meta,
                call.project,
            ),
            None,
        )
    }

    fn has_dependencies(row: &BatchFileResultNapi) -> bool {
        row.dependencies.is_some()
    }

    fn leave_out_shared_dependencies(row: &mut [(BatchFileResultNapi, bool)]) -> bool {
        leave_out_shared_dependencies(row)
    }

    fn push_row(
        batch: &mut BatchCompileResultWithFilesNapi,
        row: BatchFileResultNapi,
        compiled: bool,
    ) {
        if compiled {
            batch.success_count += 1;
        } else {
            batch.failed_count += 1;
        }
        batch.results.push(row);
    }

    fn targets(
        targets: Vec<BatchCompileResultWithFilesNapi>,
        dependencies_shared: Vec<bool>,
        time_ms: f64,
    ) -> BatchCompileTargetsResultNapi {
        BatchCompileTargetsResultNapi {
            targets,
            dependencies_shared,
            time_ms,
        }
    }
}

pub(super) struct SharedTargetsBatch {
    pub targets: Vec<SharedBatch>,
    pub dependencies_shared: Vec<bool>,
    pub time_ms: f64,
}

impl TargetProducts for SharedProducts<'_> {
    type Targets = SharedTargetsBatch;

    fn compile_targets(
        &self,
        call: TargetsCompileCall<'_, '_>,
    ) -> (SfcTargetsCompileResult, Option<Vec<SharedDependencyPaths>>) {
        compile_sfc_for_adapter_targets_with_shared_dependencies(
            call.descriptor,
            call.options,
            call.targets,
            call.template_syntax,
            call.custom_elements,
            call.codegen_options,
            call.experimentals,
            call.nuxt_page_meta,
            call.project,
            self.0,
        )
        .into_parts()
    }

    fn has_dependencies(row: &SharedRow) -> bool {
        row.paths.is_some() || row.row.dependencies.is_some()
    }

    fn leave_out_shared_dependencies(row: &mut [(SharedRow, bool)]) -> bool {
        let Some((first, later)) = row.split_first_mut() else {
            return false;
        };
        if later.is_empty() || !Self::has_dependencies(&first.0) {
            return false;
        }
        let equal = if first.0.paths.is_none() && later.iter().all(|(row, _)| row.paths.is_none()) {
            // Vapor's separately compiled targets keep ordinary owned paths.
            later
                .iter()
                .all(|(row, _)| row.row.dependencies == first.0.row.dependencies)
        } else {
            // Partial failures retain their successful targets' path products.
            // Compare the complete normalized lists without dropping a failed row.
            let names = |row: &SharedRow| {
                Paths::new(
                    row.paths.as_deref().cloned().unwrap_or_default(),
                    row.row.dependencies.clone(),
                    None,
                )
            };
            let first_names = names(&first.0);
            later
                .iter()
                .all(|(row, _)| Self::has_dependencies(row) && first_names.same_names(&names(row)))
        };
        if !equal {
            return false;
        }
        for (row, _) in later {
            row.paths = None;
            row.row.dependencies = None;
        }
        true
    }

    fn push_row(batch: &mut SharedBatch, row: SharedRow, compiled: bool) {
        if compiled {
            batch.success_count += 1;
        } else {
            batch.failed_count += 1;
        }
        batch.results.push(row);
    }

    fn targets(
        targets: Vec<SharedBatch>,
        dependencies_shared: Vec<bool>,
        time_ms: f64,
    ) -> SharedTargetsBatch {
        SharedTargetsBatch {
            targets,
            dependencies_shared,
            time_ms,
        }
    }
}
