//! Bind authored generic names and component helper spellings before emission.

use crate::virtual_ts::generated_names::{self, Binding};
use crate::virtual_ts::generic_parameters::GenericParameters;
use crate::virtual_ts::types::VirtualTsGenerationOptions;
use vize_carton::{FxHashSet, String};
use vize_croquis::Croquis;

pub(super) fn bind(
    summary: &Croquis,
    options: VirtualTsGenerationOptions<'_>,
    (generic_param, has_template_ast, template_usage_names): (
        Option<&str>,
        bool,
        &FxHashSet<String>,
    ),
) -> (Option<GenericParameters>, Binding) {
    let local_generic_parameters = options
        .generic_parameters
        .is_none()
        .then(|| generic_param.map(GenericParameters::parse))
        .flatten();
    let generic_parameters = options
        .generic_parameters
        .or(local_generic_parameters.as_ref());
    let binding = generated_names::bind(generic_parameters, summary);
    if !options.hoist_shared_preamble && !summary.component_usages.is_empty() {
        let fallback_names = (!has_template_ast)
            .then(|| generated_names::component_helper_reads_without_ast(summary));
        // Include the same conservative type-only template reads as the caller.
        generated_names::prepare_component_helpers(summary, |name| {
            template_usage_names.contains(name)
                || fallback_names
                    .as_ref()
                    .is_some_and(|names| names.contains(name))
        });
    }
    (local_generic_parameters, binding)
}
