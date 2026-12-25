//! # vize_typechecker_config
//!
//! What a TypeScript project says about itself: the options its `tsconfig`
//! chain adds up to, which config owns a source, and which file a package
//! import reaches. Reading is all it does; no session is started here.

#[cfg(feature = "native")]
#[doc(hidden)]
pub mod compiler_inputs;
#[cfg(feature = "native")]
#[doc(hidden)]
pub mod compiler_options;
#[cfg(feature = "native")]
mod compiler_options_snapshot;
pub mod package_route;
#[cfg(feature = "native")]
#[doc(hidden)]
pub mod paths;
#[cfg(feature = "native")]
#[doc(hidden)]
pub mod references;
#[cfg(feature = "native")]
mod source_policy;
#[cfg(feature = "native")]
#[doc(hidden)]
pub mod vue_compiler_options;

#[cfg(feature = "native")]
pub use compiler_inputs::ConfigurationObservations;
#[cfg(feature = "native")]
pub use compiler_options::{UnresolvedExtends, unresolved_extends};
#[cfg(feature = "native")]
#[doc(hidden)]
pub use compiler_options_snapshot::anchor_relative_types;
#[cfg(feature = "native")]
pub use compiler_options_snapshot::{CompilerOptionsSnapshot, snapshot_tsconfig_compiler_options};
pub use package_route::{
    PackageResolutionContext, PackageResolutionMode, PackageRoute, PackageRouteBinding,
    PackageRouteLookup, PackageRouteMetrics, PackageRouteResolver, PackageRouteSource,
    PackageRouteValidationScope, PackageSourceOptions, is_package_member,
    is_package_self_reference_scope,
};
#[cfg(feature = "native")]
pub use references::{
    TsconfigOwnershipCache, TsconfigOwnershipOptions, TsconfigOwnershipSnapshot,
    TsconfigSourceKind, TsconfigWildcard, TsconfigWildcardUsage,
};
#[cfg(feature = "native")]
#[doc(hidden)]
pub use source_policy::SourceFilePolicy;
#[cfg(feature = "native")]
pub use vue_compiler_options::{
    snapshot_tsconfig_vue_compiler_options, snapshot_tsconfig_vue_target,
};
