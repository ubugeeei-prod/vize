//! SFC parsing for the cross-file lint lane: the Croquis analysis of each
//! `.vue` target and the offsets its script- and template-relative
//! diagnostics shift by.

use std::path::Path;
use vize_ast::{PropNode, TemplateChildNode};
use vize_compiler_sfc::{
    SfcParseOptions,
    croquis::{SfcCroquisOptions, analyze_sfc_descriptor_with_occurrences as capture_sfc},
    parse_sfc,
};
use vize_parser::Parser;
use vize_semantic::croquis::NuxtTemplateRenderFacts;
use vize_semantic::{
    Croquis, EffectGraphScript, EffectGraphSummary, build_effect_graph_from_sfc_scripts,
};
use vize_shared_lib::{Allocator, profile, profiler::global_profiler};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum FallthroughRoot {
    Teleport,
    Fragment,
    Text,
}

#[derive(Clone, Copy, Debug, Default)]
pub(super) struct CrossFileSourceOffsets {
    pub(super) script: u32,
    setup: Option<(u32, u32)>,
    pub(super) template: u32,
    pub(super) fallthrough_root: Option<FallthroughRoot>,
    pub(super) script_uses_attrs: bool,
}

impl CrossFileSourceOffsets {
    pub(super) fn map_script(self, position: u32) -> u32 {
        if let Some((virtual_start, authored_start)) = self.setup
            && position >= virtual_start
        {
            authored_start + (position - virtual_start)
        } else {
            self.script + position
        }
    }
}

pub(super) struct CrossFileSfcAnalysis {
    pub(super) analysis: Croquis,
    pub(super) offsets: CrossFileSourceOffsets,
    pub(super) effects: EffectGraphSummary,
}

pub(super) fn analyze_sfc_for_cross_file(
    source: &str,
    path: &Path,
) -> Option<CrossFileSfcAnalysis> {
    let filename = path.to_string_lossy();
    let descriptor = profile!(
        "cli.lint.cross_file.sfc.descriptor",
        parse_sfc(
            source,
            SfcParseOptions {
                filename: filename.as_ref().into(),
                ..Default::default()
            },
        )
    )
    .ok()?;

    let mut offsets = CrossFileSourceOffsets::default();
    if let (Some(script), Some(setup)) = (&descriptor.script, &descriptor.script_setup) {
        offsets.setup = Some((script.content.len() as u32 + 1, setup.loc.start as u32));
    }

    if let Some(script_setup) = descriptor.script_setup.as_ref() {
        offsets.script = if descriptor.script.is_some() {
            descriptor
                .script
                .as_ref()
                .map(|script| script.loc.start as u32)
                .unwrap_or(script_setup.loc.start as u32)
        } else {
            script_setup.loc.start as u32
        };
    } else if let Some(script) = descriptor.script.as_ref() {
        offsets.script = script.loc.start as u32;
    }

    let mut template_admitted = false;
    let mut analysis = if let Some(template) = descriptor.template.as_ref() {
        offsets.template = template.loc.start as u32;
        let allocator = Allocator::with_capacity((template.content.len() * 4).max(64 * 1024));
        let parser = Parser::new(&allocator, template.content.as_ref());
        let (root, parse_errors) = parser.parse();
        template_admitted = parse_errors.is_empty();
        let template_ast = if parse_errors.iter().any(|error| !error.is_recoverable()) {
            None
        } else {
            if vize_ir_l1::container::lang::is_html_template(template.lang.as_deref()) {
                offsets.fallthrough_root = fallthrough_root(&root);
            }
            Some(&root)
        };
        capture_sfc(&descriptor, template_ast, SfcCroquisOptions::full())
            .0
            .croquis
    } else {
        capture_sfc(&descriptor, None, SfcCroquisOptions::full())
            .0
            .croquis
    };

    // Use the descriptor and template admission already produced above. Missing
    // analysis is never promoted into a proof; external/preprocessed sources and
    // custom blocks retain the existing conservative duplicate-ID behavior.
    let inline_template = descriptor.template.as_ref().is_some_and(|template| {
        template.src.is_none()
            && vize_ir_l1::container::lang::is_html_template(template.lang.as_deref())
    });
    let inline_scripts = [descriptor.script.as_ref(), descriptor.script_setup.as_ref()]
        .into_iter()
        .flatten()
        .all(|script| {
            script.src.is_none() && matches!(script.lang.as_deref(), None | Some("js" | "ts"))
        });
    if !template_admitted
        || !inline_template
        || !inline_scripts
        || !descriptor.custom_blocks.is_empty()
        || !descriptor.css_vars.is_empty()
    {
        analysis.nuxt_static_render_script = Some(false);
        if let Some(facts) = analysis.nuxt_render_template.as_mut() {
            facts.admitted = false;
        }
    } else {
        // The successful full original template parse above also proves zero
        // elements for an empty template; this is explicit descriptor evidence.
        let template_facts: &mut NuxtTemplateRenderFacts =
            analysis.nuxt_render_template.get_or_insert_default();
        template_facts.admitted = true;
        if descriptor.script.is_none() && descriptor.script_setup.is_none() {
            analysis.nuxt_static_render_script = Some(true);
        }
    }

    if offsets.fallthrough_root.is_some() || analysis.template_info.inherit_attrs_disabled {
        offsets.script_uses_attrs = descriptor.script.as_ref().is_some_and(|script| {
            super::uses_attrs::source_uses_vue_attrs(
                script.content.as_ref(),
                false,
                matches!(script.lang.as_deref(), Some("jsx" | "tsx")),
            )
        }) || descriptor.script_setup.as_ref().is_some_and(|script| {
            super::uses_attrs::source_uses_vue_attrs(
                script.content.as_ref(),
                true,
                matches!(script.lang.as_deref(), Some("jsx" | "tsx")),
            )
        });
    }

    let script = descriptor
        .script
        .as_ref()
        .map(|block| EffectGraphScript::new(block.content.as_ref(), block.lang.as_deref()));
    let setup = descriptor
        .script_setup
        .as_ref()
        .map(|block| EffectGraphScript::new(block.content.as_ref(), block.lang.as_deref()));
    let effects = profile!("cli.lint.cross_file.sfc.effect_graph", {
        // The shared builder parses each supplied block in its declared grammar.
        // Count those inputs separately from the one descriptor/graph call.
        global_profiler().record_counter(
            "cli.lint.cross_file.sfc.effect_script_parse_inputs",
            u64::from(script.is_some()) + u64::from(setup.is_some()),
        );
        build_effect_graph_from_sfc_scripts(script, setup).summary()
    });

    Some(CrossFileSfcAnalysis {
        analysis,
        offsets,
        effects,
    })
}

fn fallthrough_root(root: &vize_ast::RootNode<'_>) -> Option<FallthroughRoot> {
    let mut significant = root
        .children
        .iter()
        .filter(|child| match child {
            TemplateChildNode::Comment(_) => false,
            TemplateChildNode::Text(text) => !text.content.trim().is_empty(),
            _ => true,
        })
        .peekable();
    let first = significant.next()?;
    if has_root_directive(first, &["if"]) {
        while significant
            .peek()
            .is_some_and(|child| has_root_directive(child, &["else-if", "else"]))
        {
            significant.next();
        }
        return significant.next().map(|_| FallthroughRoot::Fragment);
    }
    if significant.next().is_some() {
        return Some(FallthroughRoot::Fragment);
    }
    match first {
        TemplateChildNode::Element(_) if has_root_directive(first, &["for"]) => {
            Some(FallthroughRoot::Fragment)
        }
        TemplateChildNode::Element(element) if element.tag.eq_ignore_ascii_case("teleport") => {
            Some(FallthroughRoot::Teleport)
        }
        // The active branch and the actual rendered root are not known here.
        TemplateChildNode::If(_) | TemplateChildNode::IfBranch(_) => None,
        TemplateChildNode::Element(element)
            if element.tag.eq_ignore_ascii_case("suspense")
                || element.tag.eq_ignore_ascii_case("keepalive") =>
        {
            None
        }
        TemplateChildNode::Text(_) | TemplateChildNode::Interpolation(_) => {
            Some(FallthroughRoot::Text)
        }
        TemplateChildNode::For(_) => Some(FallthroughRoot::Fragment),
        _ => None,
    }
}

fn has_root_directive(child: &TemplateChildNode<'_>, names: &[&str]) -> bool {
    matches!(child, TemplateChildNode::Element(element) if element.props.iter().any(|prop| {
        matches!(prop, PropNode::Directive(directive) if names.contains(&directive.name))
    }))
}

#[cfg(test)]
mod nuxt_render_tests;
