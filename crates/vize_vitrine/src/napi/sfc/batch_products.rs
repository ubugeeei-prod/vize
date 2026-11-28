//! Owned Rust products and call-scoped dependency products share compilation.

#![expect(
    clippy::disallowed_types,
    reason = "immutable call-scoped dependency products"
)]

use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_atelier_sfc::script::SfcTypeProject;
use vize_atelier_sfc::{
    BatchDependencyNames, SfcCompileExperimentalOptions, SfcCompileOptions, SfcCompileResult,
    SfcDescriptor, SfcError, SfcScriptOutputMode, SharedDependencyPaths,
    compile_sfc_for_adapter_with_project, compile_sfc_for_adapter_with_shared_dependencies,
};

use super::types::{BatchCompileResultWithFilesNapi, BatchFileResultNapi};

pub(super) struct CompileCall<'a, 'source> {
    pub descriptor: &'a SfcDescriptor<'source>,
    pub options: SfcCompileOptions,
    pub template_syntax: TemplateSyntaxMode,
    pub custom_elements: CustomElementMatcher,
    pub codegen_options: CodegenOptions,
    pub script_output: SfcScriptOutputMode,
    pub experimentals: SfcCompileExperimentalOptions,
    pub nuxt_page_meta: bool,
    pub project: Option<&'a SfcTypeProject>,
}

pub(super) trait BatchProducts: Sync {
    type Paths: Default + Send;
    type Row: Send;
    type Batch: Send;

    fn compile(
        &self,
        call: CompileCall<'_, '_>,
    ) -> Result<(SfcCompileResult, Self::Paths), SfcError>;
    fn row(row: BatchFileResultNapi, paths: Self::Paths) -> Self::Row;
    fn batch(
        rows: Vec<Self::Row>,
        success_count: u32,
        failed_count: u32,
        time_ms: f64,
    ) -> Self::Batch;
}

pub(super) struct OwnedProducts;

impl BatchProducts for OwnedProducts {
    type Paths = ();
    type Row = BatchFileResultNapi;
    type Batch = BatchCompileResultWithFilesNapi;

    fn compile(&self, call: CompileCall<'_, '_>) -> Result<(SfcCompileResult, ()), SfcError> {
        compile_sfc_for_adapter_with_project(
            call.descriptor,
            call.options,
            call.template_syntax,
            call.custom_elements,
            call.codegen_options,
            call.script_output,
            call.experimentals,
            call.nuxt_page_meta,
            call.project,
        )
        .map(|product| (product, ()))
    }

    fn row(row: BatchFileResultNapi, (): ()) -> BatchFileResultNapi {
        row
    }

    fn batch(
        results: Vec<BatchFileResultNapi>,
        success_count: u32,
        failed_count: u32,
        time_ms: f64,
    ) -> BatchCompileResultWithFilesNapi {
        BatchCompileResultWithFilesNapi {
            results,
            success_count,
            failed_count,
            time_ms,
        }
    }
}

pub(super) struct SharedProducts<'a>(pub &'a BatchDependencyNames);

pub(super) struct SharedRow {
    pub row: BatchFileResultNapi,
    pub paths: Option<Box<SharedDependencyPaths>>,
}

pub(super) struct SharedBatch {
    pub results: Vec<SharedRow>,
    pub success_count: u32,
    pub failed_count: u32,
    pub time_ms: f64,
}

impl BatchProducts for SharedProducts<'_> {
    type Paths = SharedDependencyPaths;
    type Row = SharedRow;
    type Batch = SharedBatch;

    fn compile(
        &self,
        call: CompileCall<'_, '_>,
    ) -> Result<(SfcCompileResult, SharedDependencyPaths), SfcError> {
        compile_sfc_for_adapter_with_shared_dependencies(
            call.descriptor,
            call.options,
            call.template_syntax,
            call.custom_elements,
            call.codegen_options,
            call.script_output,
            call.experimentals,
            call.nuxt_page_meta,
            call.project,
            self.0,
        )
        .map(|product| product.into_parts())
    }

    fn row(row: BatchFileResultNapi, paths: SharedDependencyPaths) -> SharedRow {
        SharedRow {
            row,
            paths: (!paths.is_empty()).then(|| Box::new(paths)),
        }
    }

    fn batch(
        results: Vec<SharedRow>,
        success_count: u32,
        failed_count: u32,
        time_ms: f64,
    ) -> SharedBatch {
        SharedBatch {
            results,
            success_count,
            failed_count,
            time_ms,
        }
    }
}
