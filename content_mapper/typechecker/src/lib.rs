//! # vize_content_mapper_typechecker
//!
//! The content mapper's projection for type checking: one authored Vue file as
//! the TypeScript its host checks, with the spans that lead every answer back
//! to the authored text. The wire and the project state belong to the server.

use vize_typechecker_generator::{
    authored_sfc, script_parse, template_diagnostic_directives, virtual_ts,
};
use vize_typechecker_projector::{
    art_usage, component_literal_key, diagnostics, digest, javascript_sfc, jsx_reference,
    setup_props, typed_router, vue_check_options, vue_codegen, vue_compiler_comments,
};

mod config;
#[cfg(test)]
mod config_tests;
#[cfg(test)]
mod generic_attribute_tests;
mod transform;
#[cfg(test)]
mod tsx_syntax_tests;

pub use config::{ContentMapperProjectConfiguration, ContentMapperProjectContext};
pub use transform::{
    CONTENT_MAPPER_GENERATED_DIAGNOSTIC_CODE, CONTENT_MAPPER_SFC_PARSE_ERROR_CODE,
    CONTENT_MAPPER_VIRTUAL_EXTENSION, ContentMapperDiagnostic, ContentMapperDiagnosticDirective,
    ContentMapperDiagnosticDirectives, ContentMapperSemanticLink, ContentMapperSpan,
    ContentMapperTransform, ContentMapperTransformOptions, ContentMapperTypeSources,
    ContentMapperUnusedExpectDiagnostic, generate_vue_content_mapper_transform,
    generate_vue_content_mapper_transform_with_options,
    generate_vue_content_mapper_transform_with_project_context,
    generate_vue_content_mapper_transform_with_project_options,
    generate_vue_content_mapper_transform_with_type_sources,
};
