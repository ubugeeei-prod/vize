//! Authored mappings for generated Options API template bindings.

use super::{OptionsApiScriptFacts, is_safe_value_identifier, unresolved_extends_template_names};
use crate::virtual_ts::component_reference::options_api_reserved_binding_local;
use crate::virtual_ts::generated_names;
use crate::virtual_ts::helpers::is_reserved_identifier;
use crate::virtual_ts::helpers::shared_types::{OPTIONS_BINDING, OPTIONS_INSTANCE};
use crate::virtual_ts::scope::{
    authored_instance_declares_unknown_names, is_strict_template_context_candidate,
};
use crate::virtual_ts::{VirtualTsOptions, VizeMapping, VizeSemanticLink, VizeSemanticLinkKind};
use vize_carton::{FxHashSet, String, append};
use vize_croquis::{BindingType, Croquis};

/// Emit the profiled Options API variables without growing the root generator.
#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
pub(in crate::virtual_ts::generator) fn emit_options_api_variables(
    parses: Option<&vize_croquis::script_parser::ScriptParses<'_>>,
    enabled: bool,
    output: (
        &mut crate::virtual_ts::TextBuf,
        &mut Vec<VizeSemanticLink>,
        &mut Vec<VizeMapping>,
    ),
    summary: &Croquis,
    options: &VirtualTsOptions,
    script: Option<&str>,
    script_facts: (&OptionsApiScriptFacts, bool),
    offset: &dyn Fn(usize) -> usize,
) {
    if !enabled {
        return;
    }
    let (ts, links, mappings) = output;
    vize_carton::profile!(
        "canon.virtual_ts.generate_options_api_variables",
        links.extend(generate_options_api_variables(
            parses,
            ts,
            summary,
            options,
            script,
            script_facts,
            mappings,
            offset,
        ))
    );
}

// Emit declarations for Options API template bindings (`data`/`computed`/
// `methods`/`inject`/`setup`/`props`, plus legacy globals) when the caller
// enables Options API / legacy checking.
//
// `script_facts` pairs the analyzed script facts with whether this is the Vue 3
// Options API shape whose unknown template names the undefined-reference pass
// declares from the authored default export's instance (see
// `generate_undefined_refs`; the pass also needs a cleanly parsed script, which
// `authored_instance_declares_unknown_names` checks here). There a member of an
// imported `extends:` base resolves with its declared type through that
// instance, so the untyped `any` fallback is kept only for the names that pass
// cannot declare; a second `const` for a declared name would redeclare it
// (`TS2451`) and win with `any`.
#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
fn generate_options_api_variables(
    parses: Option<&vize_croquis::script_parser::ScriptParses<'_>>,
    mut ts: &mut crate::virtual_ts::TextBuf,
    summary: &Croquis,
    options: &VirtualTsOptions,
    script: Option<&str>,
    script_facts: (&OptionsApiScriptFacts, bool),
    mappings: &mut Vec<VizeMapping>,
    offset: &dyn Fn(usize) -> usize,
) -> Vec<VizeSemanticLink> {
    let (script_facts, authored_instance_declares_unknowns) = script_facts;
    let mut links = Vec::new();
    // Options from a normal script remain visible with a second setup block.
    // Setup macro props already have their own projection, including referenced
    // types whose individual names are absent from macros.props().
    let macro_prop_names: FxHashSet<&str> = summary
        .macros
        .props()
        .iter()
        .map(|prop| prop.name.as_str())
        .collect();
    let configured_globals: FxHashSet<&str> = options
        .template_globals
        .iter()
        .map(|global| global.name.as_str())
        .collect();
    // A `{ get, set }` computed is a writable instance property: assigning to
    // it from the template is valid, where a getter-only computed stays
    // read-only like every other option member.
    let writable_computed = &script_facts.writable_computed;
    let mut names: Vec<(String, bool)> =
        crate::virtual_ts::script_facts::with_bindings(summary, |bindings| {
            let script_setup = bindings.is_script_setup();
            bindings
                .typed()
                .filter_map(|(name, binding_type)| {
                    let mutable = match binding_type {
                        BindingType::Data => true,
                        BindingType::Options => writable_computed.contains(name),
                        BindingType::VueGlobal => false,
                        BindingType::Props if !script_setup && !macro_prop_names.contains(name) => {
                            false
                        }
                        _ => return None,
                    };
                    if configured_globals.contains(name) || !is_safe_value_identifier(name) {
                        return None;
                    }
                    Some((String::from(name), mutable))
                })
                .collect()
        });
    names.sort_by(|left, right| left.0.cmp(&right.0));
    names.dedup_by(|left, right| left.0 == right.0);
    let mut inherited_unknown_names = unresolved_extends_template_names(
        summary,
        &configured_globals,
        script_facts.has_unresolved_extends,
    );
    if authored_instance_declares_unknowns
        && !inherited_unknown_names.is_empty()
        && authored_instance_declares_unknown_names(parses, script)
    {
        // The undefined-reference pass declares each of these names from the
        // authored instance with the member's type; a second `const` here would
        // redeclare it (`TS2451`, unmapped and dropped) and win with `any`.
        // Only a name that pass cannot declare keeps the untyped fallback: a
        // contextual keyword such as `as`, which component APIs legitimately
        // expose, or an expression identifier the analyzer never recorded as
        // an undefined reference.
        let undefined_refs = crate::virtual_ts::script_facts::undefined_refs(summary);
        inherited_unknown_names.retain(|name| {
            !is_strict_template_context_candidate(name)
                || !undefined_refs
                    .iter()
                    .any(|reference| reference.name.as_str() == name.as_str())
        });
    }

    if names.is_empty() && inherited_unknown_names.is_empty() {
        return Vec::new();
    }

    ts.push_str("  // Options API template bindings\n");
    // The shared helper module declares both aliases once per program.
    if !generated_names::shares_helpers() {
        ts.push_str(
            "  type $OptionsInstance<T> = T extends abstract new (...args: any) => infer I ? I : any;\n",
        );
        ts.push_str(
            "  type $OptionsBinding<T, K extends string> = K extends keyof $OptionsInstance<T> ? $OptionsInstance<T>[K] : any;\n",
        );
    }
    let binding = generated_names::shared(OPTIONS_BINDING);
    if names.iter().any(|(name, _)| is_reserved_identifier(name)) {
        let instance = generated_names::shared(OPTIONS_INSTANCE);
        append!(
            ts,
            "  const __vize_options_instance = {{}} as {instance}<typeof __default__>;\n"
        );
    }
    for (name, mutable) in &names {
        let generated_start = if is_reserved_identifier(name) {
            // A reserved name cannot be a local, so template expressions
            // read it through the instance. A component reference cannot
            // (`typeof __vize_options_instance["as"]` is no component
            // binding), so the name also gets the safe local the
            // `<script setup>` projection declares for it: `<component
            // :is="as">` resolves `typeof _as` exactly as it does there.
            let local = options_api_reserved_binding_local(summary, options, name);
            append!(
                ts,
                "  const {local}: {binding}<typeof __default__, \"{name}\"> = (void 0) as any; void {local};\n"
            );
            ts.push_str("  void __vize_options_instance[\"");
            let start = ts.len();
            append!(ts, "{name}\"];\n");
            start
        } else {
            let declaration = if *mutable { "var" } else { "const" };
            let start = ts.len() + 3 + declaration.len();
            append!(
                ts,
                "  {declaration} {name}: {binding}<typeof __default__, \"{name}\"> = (void 0) as any;\n"
            );
            start
        };
        let Some((start, end)) = crate::virtual_ts::script_facts::binding_span(summary, name)
        else {
            continue;
        };
        if script.and_then(|script| script.get(start as usize..end as usize)) != Some(name.as_ref())
        {
            continue;
        }
        let original = offset(start as usize)..offset(end as usize);
        let generated = generated_start..generated_start + name.len();
        if let Some(source_range) =
            super::super::script_module::mapped_binding_range(mappings, &original)
        {
            links.push(VizeSemanticLink {
                source_range,
                target_range: generated.clone(),
                kind: VizeSemanticLinkKind::VueOptionsApiBinding,
            });
        }
        mappings.push(VizeMapping {
            gen_range: generated,
            src_range: original,
            sub_spans: Vec::new(),
        });
    }
    if !inherited_unknown_names.is_empty() {
        ts.push_str("  // Unresolved imported Options API extends bindings\n");
        for name in &inherited_unknown_names {
            append!(ts, "  const {name}: any = undefined as any;\n");
        }
    }
    ts.push_str("  ");
    for (name, _) in &names {
        if !is_reserved_identifier(name) {
            append!(ts, "void {name};");
        }
    }
    for name in &inherited_unknown_names {
        append!(ts, "void {name};");
    }
    ts.push('\n');
    links
}
