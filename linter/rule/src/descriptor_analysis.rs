//! The binding analysis of an SFC descriptor, as lint reads it.

use std::borrow::Cow;

use vize_compiler_sfc::croquis::SfcCroquisOptions;
use vize_semantic::Croquis;

use crate::markup::LintInput;
use crate::script_parses::SfcScripts;
use crate::type_sources::RunTypeSources;

/// Relations the binding analysis populates only for a rule that reads them.
#[derive(Clone, Copy, Default)]
pub struct ReadDemand {
    /// Setup bindings nothing reads (`vue/no-unused-setup-bindings`).
    pub unused: bool,
    /// Script names the template and `<style>` `v-bind()` read.
    pub template_reads: bool,
}

impl ReadDemand {
    fn options(self, derived: bool) -> SfcCroquisOptions {
        let options = SfcCroquisOptions::lint_demand();
        let options = if self.unused {
            options.with_unused_bindings()
        } else {
            options
        };
        let options = if self.template_reads {
            options.with_template_binding_reads()
        } else {
            options
        };
        if derived {
            options.with_derived_template()
        } else {
            options
        }
    }
}

/// Where an SFC's imported macro types resolve: its path, and the disk view a
/// run shares across files (`None` reads a fresh view for this SFC).
#[derive(Clone)]
pub struct MacroTypeResolution<'a> {
    pub filename: Cow<'a, str>,
    pub sources: Option<&'a vize_compiler_sfc::script::TypeSourceSnapshot>,
}

impl<'a> MacroTypeResolution<'a> {
    /// `filename`'s resolution through the run's view, if the linter has one.
    pub fn new(sources: Option<&'a RunTypeSources>, filename: &'a str) -> Self {
        Self {
            filename: sources.map_or(Cow::Borrowed(filename), |sources| {
                sources.importer(filename)
            }),
            sources: sources.map(|sources| &sources.snapshot),
        }
    }
}

pub fn analyze_descriptor_for_lint(
    scripts: &SfcScripts<'_>,
    template: Option<&LintInput<'_>>,
    resolve: Option<MacroTypeResolution<'_>>,
    demand: ReadDemand,
    derived: bool,
) -> Croquis {
    analyze_descriptor_for_lint_with_template(scripts, template, resolve, demand, derived)
}

pub fn analyze_descriptor_for_lint_with_template(
    scripts: &SfcScripts<'_>,
    template: Option<&LintInput<'_>>,
    resolve: Option<MacroTypeResolution<'_>>,
    demand: ReadDemand,
    derived: bool,
) -> Croquis {
    let options = demand.options(derived);
    let template = template.map(LintInput::lint_template);
    match resolve {
        Some(resolve) => {
            vize_compiler_sfc::croquis::analyze_sfc_descriptor_with_lint_template_resolved(
                scripts,
                template,
                options,
                &resolve.filename,
                resolve.sources,
            )
        }
        None => vize_compiler_sfc::croquis::analyze_sfc_descriptor_with_lint_template(
            scripts, template, options,
        ),
    }
}

/// Request positive authored reads within the existing single descriptor draw.
pub fn analyze_descriptor_for_component_reads(
    scripts: &SfcScripts<'_>,
    template: Option<&LintInput<'_>>,
    resolve: Option<MacroTypeResolution<'_>>,
    demand: ReadDemand,
    derived: bool,
) -> Croquis {
    if scripts
        .descriptor()
        .script_setup
        .as_ref()
        .is_none_or(|script| {
            script.src.is_some()
                || script
                    .lang
                    .as_deref()
                    .is_some_and(|lang| !matches!(lang, "js" | "ts" | "jsx" | "tsx"))
        })
    {
        return analyze_descriptor_for_lint_with_template(
            scripts, template, resolve, demand, derived,
        );
    }
    let options = demand.options(derived);
    let template = template.map(LintInput::lint_template);
    let (mut analysis, packet) = match resolve {
        Some(resolve) => {
            vize_compiler_sfc::croquis::analyze_sfc_descriptor_with_lint_template_and_occurrences_resolved(
                scripts,
                template,
                options,
                &resolve.filename,
                resolve.sources,
            )
        }
        None => {
            vize_compiler_sfc::croquis::analyze_sfc_descriptor_with_lint_template_and_occurrences(
                scripts, template, options,
            )
        }
    };
    let component_reads = analysis.croquis.authored_component_reads_are_qualified();
    // Preserve the complete editor refusal separately from independently
    // source-witnessed positive reads admitted by the original SFC wrapper.
    analysis.croquis.retain_authored_binding_reads(packet);
    analysis
        .croquis
        .qualify_authored_component_reads(component_reads);
    analysis.croquis
}
