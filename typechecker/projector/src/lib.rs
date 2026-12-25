//! # vize_typechecker_projector
//!
//! One authored Vue file as the TypeScript a checker reads: the project's Vue
//! options, its style modules, typed routes and imported prop types applied to
//! what [`vize_typechecker_generator`] writes. `vize check`, the editor and the
//! content mapper share this step, and the declarations a package ships take the
//! same route; which files a project has is not known here.

#[doc(hidden)]
pub mod art_usage;
#[doc(hidden)]
pub mod component_literal_key;
#[doc(hidden)]
pub mod css_modules;
mod css_var_usage;
pub mod declaration_path;
#[cfg(feature = "authored-declarations")]
#[doc(hidden)]
pub mod declaration_products;
#[doc(hidden)]
pub mod diagnostic_route;
pub mod diagnostics;
#[doc(hidden)]
pub mod digest;
#[doc(hidden)]
pub mod import_syntax;
#[doc(hidden)]
pub mod javascript_sfc;
#[doc(hidden)]
pub mod jsx_reference;
#[doc(hidden)]
pub mod passthrough_probes;
#[doc(hidden)]
pub mod setup_props;
#[cfg(feature = "test-support")]
#[doc(hidden)]
pub mod test_support;
#[doc(hidden)]
pub mod typed_router;
#[doc(hidden)]
pub mod vue_check_options;
pub mod vue_codegen;
#[doc(hidden)]
pub mod vue_compiler_comments;
#[doc(hidden)]
pub mod vue_template_ref_global;
#[doc(hidden)]
pub mod vue_template_ref_module;

use vize_typechecker_config::{PackageResolutionMode, package_route};
use vize_typechecker_generator::{script_parse, sfc_typecheck, text_scan, virtual_ts};
